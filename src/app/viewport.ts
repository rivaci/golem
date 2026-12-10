import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Part } from '../core/character';
import { changeSpeed, FLY_SPEED, flyDirection, slide, turn } from '../core/fly';
import { handlesOf, type HandleKey } from '../core/handles';
import { defaultKeymap, flyActionFor, type FlyAction, type Keymap } from '../core/keymap';
import type { Mesh } from '../core/mesher';
import type { Vec3 } from '../core/vec3';
import { PixelPatterns } from './patternShader';

export interface ViewportEvents {
  /** The user clicked the surface (at `point`) or the empty background (null). */
  onPick(point: Vec3 | null): void;
  /** A handle of the selected part is being dragged. */
  onHandleMove(key: HandleKey, position: Vec3): void;
  /** The drag is over. */
  onHandleRelease(): void;
  /** The wheel changed the flying speed, now `speed` units per second. */
  onFlySpeedChange(speed: number): void;
}

/** A flight through the view, while the right button is held (see Viewport.startFlight). */
interface Flight {
  yaw: number;
  pitch: number;
  /** The flying keys held down, by KeyboardEvent.code, and the move each one makes. */
  keys: Map<string, FlyAction>;
  /** How far the orbit's center was from the camera when the flight began. */
  distance: number;
  lastFrame: number;
}

const ACCENT = 0xc0643b;
const CLICK_TOLERANCE = 5; // pixels the pointer may move and still count as a click
const HANDLE_GEOMETRY = new THREE.SphereGeometry(0.03, 16, 12);
const AXIS_VECTORS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

/**
 * A capsule from the origin up the Y axis to (0, length, 0), of radius ra at the bottom and rb at
 * the top (Three.js has no tapered capsule): its outline, from pole to pole, turned around the axis.
 */
function capsuleGeometry(length: number, ra: number, rb: number): THREE.LatheGeometry {
  const profile: THREE.Vector2[] = [];
  // An arc of the sphere of `radius` around (0, y), at angles measured from its bottom pole.
  const arc = (y: number, radius: number, from: number, to: number) => {
    for (let i = 0; i <= 12; i++) {
      const angle = from + ((to - from) * i) / 12;
      profile.push(new THREE.Vector2(radius * Math.sin(angle), y - radius * Math.cos(angle)));
    }
  };
  if (length <= Math.abs(ra - rb)) {
    // One end's sphere holds the other: the capsule is that sphere.
    if (ra > rb) arc(0, ra, 0, Math.PI);
    else arc(length, rb, 0, Math.PI);
  } else {
    // The straight side leaves both spheres at the same angle, which leans with the difference of radii.
    const leave = Math.PI / 2 + Math.asin((ra - rb) / length);
    arc(0, ra, 0, leave);
    arc(length, rb, leave, Math.PI);
  }
  return new THREE.LatheGeometry(profile, 24);
}

/** The 3D view: the character's surface, the selected part's outline and handles, and the camera controls. */
export class Viewport {
  private readonly container: HTMLElement;
  private readonly events: ViewportEvents;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  private readonly surface: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;
  /** The patterns the surface's materials draw at each pixel. */
  private readonly patterns = new PixelPatterns();
  private readonly outline: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly handleGroup = new THREE.Group();
  private readonly handles = new Map<HandleKey, THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>>();
  private readonly raycaster = new THREE.Raycaster();
  private activeKey: HandleKey | null = null;
  private shownPartId: string | null = null;
  private dragging = false;
  private pressedAt: { x: number; y: number } | null = null;
  private renderQueued = false;
  private flight: Flight | null = null;
  /** How fast the camera flies, in units per second: the wheel changes it during a flight. */
  flySpeed = FLY_SPEED.start;
  /** The keys, of which the flying ones move the camera. */
  keymap: Keymap = defaultKeymap();

  constructor(container: HTMLElement, events: ViewportEvents) {
    this.container = container;
    this.events = events;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.prepend(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xeeebe6);
    // A room all around, made by code, for metal to have something to reflect: lit by lamps alone,
    // it would look black but for its highlights. It also lights everything a little.
    const environment = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    environment.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9c8f80, 1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2.5, 4, 3);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(-3, 2, -2.5);
    this.scene.add(key, rim, new THREE.GridHelper(6, 24, 0xcfc8be, 0xdfdad3));

    // A material for each of the mesh's (see setMesh).
    this.surface = new THREE.Mesh(new THREE.BufferGeometry(), []);
    this.outline = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: ACCENT, wireframe: true, transparent: true, opacity: 0.3, depthTest: false }),
    );
    this.outline.renderOrder = 1;
    this.outline.visible = false;
    this.scene.add(this.surface, this.outline, this.handleGroup);

    this.camera.position.set(2.4, 1.7, 3.4);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 0.95, 0);
    // The right button flies (see startFlight), so panning moves to the middle button (or Shift + drag).
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
    this.orbit.update();
    this.orbit.addEventListener('change', () => this.requestRender());

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSize(0.8);
    this.gizmo.addEventListener('change', () => this.requestRender());
    this.gizmo.addEventListener('dragging-changed', (event) => {
      this.dragging = event.value as boolean;
      this.orbit.enabled = !this.dragging;
      if (!this.dragging) this.events.onHandleRelease();
    });
    this.gizmo.addEventListener('objectChange', () => {
      const handle = this.activeKey && this.handles.get(this.activeKey);
      if (this.activeKey && handle) this.events.onHandleMove(this.activeKey, handle.position.toArray());
    });
    this.scene.add(this.gizmo.getHelper());

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) this.startFlight(e);
      // Only the left button picks, and a press on the gizmo is a drag, never a click.
      this.pressedAt = e.button === 0 && this.gizmo.axis === null ? { x: e.clientX, y: e.clientY } : null;
    });
    canvas.addEventListener('pointermove', (e) => {
      // A button pressed while another one is held is no pointerdown: the right one, pressed while
      // the left one orbits, flies too. Not while the gizmo moves a handle.
      if (e.button === 2 && e.buttons & 2 && !this.flight && !this.dragging) this.startFlight(e);
      const flight = this.flight;
      if (!flight) return;
      // The right button can be let go while another one is still held: that is no pointerup.
      if (!(e.buttons & 2)) {
        this.endFlight(e.buttons);
        return;
      }
      if (e.buttons & 1) {
        // Both buttons held: the camera slides, and the view does not turn.
        this.camera.position.add(new THREE.Vector3(...slide(flight.yaw, e.movementX, e.movementY, this.flySpeed)));
        return;
      }
      Object.assign(flight, turn(flight.yaw, flight.pitch, e.movementX, e.movementY));
      this.camera.quaternion.setFromEuler(new THREE.Euler(flight.pitch, flight.yaw, 0, 'YXZ'));
    });
    canvas.addEventListener('pointercancel', () => this.endFlight());
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.flight) return;
        e.preventDefault();
        this.flySpeed = changeSpeed(this.flySpeed, e.deltaY);
        this.events.onFlySpeedChange(this.flySpeed);
      },
      { passive: false },
    );
    // The right button flies: it never opens the browser's menu.
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // While flying, the flying keys only move: they neither type into the panel nor trigger
    // shortcuts. With Ctrl, Alt or Cmd, they are shortcuts again (Ctrl+D still duplicates).
    window.addEventListener(
      'keydown',
      (e) => {
        const move = this.flight && flyActionFor(this.keymap, e);
        if (!this.flight || !move) return;
        e.preventDefault();
        e.stopPropagation();
        this.flight.keys.set(e.code, move);
      },
      true,
    );
    window.addEventListener('keyup', (e) => this.flight?.keys.delete(e.code));
    window.addEventListener('blur', () => this.endFlight());
    canvas.addEventListener('pointerup', (e) => {
      if (e.button === 2) this.endFlight();
      // Every button is up: the orbit is back, if a flight kept it waiting (see endFlight).
      if (!this.flight && !this.dragging) this.orbit.enabled = true;
      const start = this.pressedAt;
      this.pressedAt = null;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= CLICK_TOLERANCE) this.click(e);
    });

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  setMesh(mesh: Mesh): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    mesh.materials.forEach(({ start, count }, m) => geometry.addGroup(start, count, m));
    this.patterns.update(mesh, geometry);
    const empty = mesh.indices.length === 0;
    if (!empty) geometry.computeBoundingSphere();
    this.surface.geometry.dispose();
    this.surface.geometry = geometry;
    for (const material of this.surface.material) material.dispose();
    // The colors come from the mesh, one per vertex (in linear light, as Three.js mixes them), and
    // the patterns are drawn over them at each pixel.
    this.surface.material = mesh.materials.map(({ roughness, metalness }) => {
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
      this.patterns.apply(material);
      return material;
    });
    this.surface.visible = !empty;
    this.requestRender();
  }

  /** Shows the outline and the handles of the selected part, or hides them. */
  showPart(part: Part | null): void {
    if (!part) {
      this.clearHandles();
      this.shownPartId = null;
      this.outline.visible = false;
      this.requestRender();
      return;
    }
    const points = handlesOf(part.shape);
    const keys = Object.keys(points) as HandleKey[];
    if (part.id !== this.shownPartId || keys.join() !== [...this.handles.keys()].join()) {
      this.clearHandles();
      for (const key of keys) {
        const handle = new THREE.Mesh(HANDLE_GEOMETRY, new THREE.MeshBasicMaterial({ depthTest: false }));
        handle.renderOrder = 2;
        handle.userData.key = key;
        this.handles.set(key, handle);
        this.handleGroup.add(handle);
      }
      this.shownPartId = part.id;
      this.activate(keys[0]);
    }
    for (const [key, handle] of this.handles) {
      if (this.dragging && key === this.activeKey) continue; // the gizmo is moving it
      handle.position.fromArray(points[key] as Vec3);
    }
    this.updateOutline(part);
    this.requestRender();
  }

  requestRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.renderer.render(this.scene, this.camera);
    });
  }

  private click(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const handleHit = this.raycaster.intersectObjects([...this.handles.values()], false)[0];
    if (handleHit) {
      this.activate(handleHit.object.userData.key as HandleKey);
      return;
    }
    const surfaceHit = this.surface.visible ? this.raycaster.intersectObject(this.surface, false)[0] : undefined;
    this.events.onPick(surfaceHit ? surfaceHit.point.toArray() : null);
  }

  /**
   * The right button is down: until it is let go, the mouse turns the view (or slides the camera,
   * while the left button is down too) and the flying keys (see keymap.ts) move the camera, at a
   * speed the wheel sets.
   */
  private startFlight(event: PointerEvent): void {
    const angles = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    const flight: Flight = {
      yaw: angles.y,
      pitch: angles.x,
      keys: new Map(),
      distance: this.camera.position.distanceTo(this.orbit.target),
      lastFrame: performance.now(),
    };
    this.flight = flight;
    this.orbit.enabled = false;
    this.pressedAt = null; // a left button pressed before is no click any more
    this.renderer.domElement.setPointerCapture(event.pointerId);
    requestAnimationFrame((now) => this.fly(flight, now));
  }

  /** One frame of a flight: moves the camera for the time since the last frame, and draws. */
  private fly(flight: Flight, now: number): void {
    if (this.flight !== flight) return; // the flight is over
    // A slow frame never makes the camera jump far.
    const seconds = Math.min(Math.max(now - flight.lastFrame, 0) / 1000, 0.1);
    flight.lastFrame = now;
    const direction = new THREE.Vector3(...flyDirection(flight.keys.values(), flight.yaw, flight.pitch));
    this.camera.position.addScaledVector(direction, this.flySpeed * seconds);
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame((next) => this.fly(flight, next));
  }

  /**
   * The right button is up: the orbit carries on around a point straight ahead of the camera, once
   * no button is held (`buttons`, as a pointer event gives them). A left button pressed before the
   * flight would otherwise make the orbit jump from where it was pressed.
   */
  private endFlight(buttons = 0): void {
    const flight = this.flight;
    if (!flight) return;
    this.flight = null;
    // As far ahead as the orbit's center was before the flight, so that zooming feels the same.
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.orbit.target.copy(this.camera.position).addScaledVector(ahead, flight.distance);
    this.orbit.enabled = !this.dragging && buttons === 0;
    this.orbit.update();
    this.requestRender();
  }

  /** Puts the gizmo on one handle and highlights it. */
  private activate(key: HandleKey): void {
    this.activeKey = key;
    for (const [k, handle] of this.handles) handle.material.color.set(k === key ? ACCENT : 0xffffff);
    const active = this.handles.get(key);
    if (active) this.gizmo.attach(active);
    this.requestRender();
  }

  private clearHandles(): void {
    this.gizmo.detach();
    for (const handle of this.handles.values()) handle.material.dispose();
    this.handleGroup.clear();
    this.handles.clear();
    this.activeKey = null;
  }

  private updateOutline(part: Part): void {
    const shape = part.shape;
    this.outline.geometry.dispose();
    this.outline.quaternion.identity();
    this.outline.scale.set(1, 1, 1);
    if (shape.kind === 'capsule') {
      const a = new THREE.Vector3().fromArray(shape.a);
      const b = new THREE.Vector3().fromArray(shape.b);
      const axis = b.clone().sub(a);
      const length = axis.length();
      this.outline.geometry = capsuleGeometry(length, shape.radius, shape.radiusB);
      this.outline.position.copy(a);
      const up = AXIS_VECTORS.y;
      this.outline.quaternion.setFromUnitVectors(up, length > 0 ? axis.divideScalar(length) : up);
    } else {
      this.outline.position.fromArray(shape.center);
      switch (shape.kind) {
        case 'sphere':
          this.outline.geometry = new THREE.SphereGeometry(shape.radius, 24, 16);
          break;
        case 'ellipsoid':
          this.outline.geometry = new THREE.SphereGeometry(1, 24, 16);
          this.outline.scale.fromArray(shape.radii);
          break;
        case 'box':
          this.outline.geometry = new RoundedBoxGeometry(...shape.size, 2, shape.rounding);
          break;
        case 'torus':
          // Three.js builds its torus around the Z axis.
          this.outline.geometry = new THREE.TorusGeometry(shape.radius, shape.tube, 12, 32);
          this.outline.quaternion.setFromUnitVectors(AXIS_VECTORS.z, AXIS_VECTORS[shape.axis]);
          break;
      }
    }
    this.outline.visible = true;
  }

  private resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }
}
