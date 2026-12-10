# Roadmap

Each item is meant to be done on its own, and comes with tests.
Effort: `S` an evening, `M` a weekend, `L` several sessions.

A few items need another one first, and say so. Additions to the file format must keep
older files opening: a new field gets a default when it is missing, and a new kind of shape
leaves older files as they are. Changing what an existing field means needs
*Migrate older file versions* (section 6) first.

## Done (v0.1)

- [x] Spheres and capsules as signed distance fields, smooth blending, left/right mirroring
- [x] Surface nets mesher with gradient normals
- [x] Binary glTF export
- [x] Immutable character model, JSON files with validation, autosave in the browser
- [x] Editing session with undo/redo and live previews
- [x] 3D view: orbit camera, click to select, drag handles with a gizmo
- [x] Side panel: list of parts, exact values, sliders, mirror toggle

## Known bugs

- [x] `S` Opening a file can leave a different part selected: the selection is kept whenever the new file has a part with the same id
- [x] `S` A mirrored part close to the middle but not exactly on it (x = 0.003 after a drag) overlaps its own copy and swells
- [x] `S` Without WebGL (turned off in the browser, or no graphics driver), the page stays blank with no message: the 3D view fails to start, and the rest of the editor with it
- [x] `M` A sharp crease (a blend of 0 or near it, or the rim of a hollow) that crosses the grid at an angle can leave a few edges shared by four triangles: the mesh has no holes, but it is not a clean manifold, which 3D printing needs. Surface nets put a single vertex in a cell even where two sheets of the surface cross it

## 1. Modeling

- [x] `S` Duplicate a part
- [x] `S` Reorder parts (the order decides how blends stack up)
- [x] `S` Hide and lock parts
- [x] `M` More shapes: ellipsoid, rounded box, torus
- [x] `M` Tapered capsule (a different radius at each end), for limbs and fingers
- [x] `M` Carving parts, subtracted with a smooth difference (eye sockets, mouths)
- [x] `M` Let the field tell how much each part contributes at a point, not only the distance
- [x] `M` A color per part, blended into vertex colors and exported to glTF (needs the item above)
- [x] `M` A material per part: roughness, metalness and a few presets (clay, stone, metal, skin). glTF has no roughness or metalness per vertex, so each triangle takes the material that prevails at it, in the 3D view as in the export, while the colors stay blended (needs the item above)
- [x] `M` Patterns made by code for each part: noise, cells and warped stripes, after MaterialX's fractal3d and worleynoise3d. Computed at each vertex and exported to glTF as vertex colors, so no UVs are needed, but no detail is finer than a grid cell (needs the item above)
- [x] `L` Fine patterns, finer than a grid cell (needs the item above), in three steps:
  - [x] `M` Unwrap the mesh into UVs: charts of triangles that face the same way, flattened and packed into a square
  - [x] `M` Bake the colors and patterns into a PNG texture for the glTF export (KTX 2.0 later) (needs the step above)
  - [x] `M` Draw the patterns per pixel in the 3D view, with bumps
- [ ] `M` Bake the patterns' relief into a normal map for the glTF export, which shows them flat for now (needs the item above)

## 2. Mesh quality and speed

- [ ] `M` Mesh in a Web Worker, so the interface never freezes
- [ ] `M` Evaluate only near the surface (narrow band, or an octree), for higher detail at the same cost
- [ ] `M` Bound each part's influence, so that a sample only evaluates the parts nearby
- [ ] `M` Smooth the mesh (Taubin), and reduce its triangle count
- [ ] `L` Dual contouring, to keep sharp edges

## 3. Rigging

- [ ] `L` Generate a skeleton from the parts (capsules become bones, linked by proximity)
- [ ] `M` Edit the joints in the 3D view
- [ ] `M` Skin weights from each bone's distance field (needs *how much each part contributes*, section 1)
- [ ] `M` Pose mode: rotate bones, deform the mesh
- [ ] `M` Export the skin to glTF (joints, weights, inverse bind matrices)

## 4. Animation

- [ ] `L` A keyframe timeline, with interpolated rotations
- [ ] `M` Procedural presets: idle, walk, wave
- [ ] `M` Export animations to glTF

## 5. Editor

- [x] `M` Fly through the 3D view: hold the right button and move with WASD (ZQSD on AZERTY), as in a game engine's editor
- [x] `M` A panel with every shortcut, where each one can be changed (kept in the browser)
- [ ] `M` Rotate and scale capsules with the gizmo
- [ ] `M` Select several parts, copy and paste them
- [ ] `M` Edit in symmetry: dragging one side moves the other
- [ ] `M` Touch support (pinch to zoom, two-finger orbit)
- [ ] `S` Dark theme

## 6. Files and sharing

- [ ] `S` Clear error messages for broken files, with the faulty field highlighted
- [ ] `M` Share a character through a link (compressed JSON in the URL)
- [ ] `S` Export a PNG preview
- [ ] `M` Export to OBJ and STL (for 3D printing)
- [ ] `M` Migrate older file versions as the format evolves
- [ ] `S` Reopen a `.glb` exported by Golem with its parts, ready to edit: the export keeps the character in the file, in glTF's room for free data (`extras`)
- [ ] `M` Open any glTF file from the computer as a reference in the 3D view, with its materials, textures and animations, to model over it or compare sizes. It is neither edited nor exported
- [ ] `L` Turn an imported mesh into a distance field, so that parts melt into it or carve it (needs the item above)

## 7. Quality

- [ ] `S` Continuous integration: type-check, tests and build on every push
- [ ] `S` Publish a live demo on GitHub Pages from the CI build
- [ ] `M` End-to-end tests of the interface (Playwright)
- [ ] `S` Validate exported files with the Khronos glTF validator in the tests
- [ ] `S` Mesher benchmarks, to track speed over time
