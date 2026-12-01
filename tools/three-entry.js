// Entry for the vendored three.js bundle (see tools/build-vendor.mjs). Named exports only, so esbuild can drop what
// the game never touches. Add a name here before using it in src/js/gfx/. Addons ride in the same bundle so they share
// the core classes. Only what src/js uses as THREE.<name> is asked for (W3-S4-04, W6-S6-03: 50 unused names pruned;
// tests/m5.test.mjs holds the list to exactly that).
export {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, Group,
  Mesh, InstancedMesh, Points, Sprite,
  BufferGeometry, BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute,
  PlaneGeometry, BoxGeometry, CylinderGeometry, SphereGeometry, CircleGeometry,
  TorusGeometry, CapsuleGeometry, ExtrudeGeometry, TubeGeometry, ShapeGeometry, Shape, Path,
  CatmullRomCurve3, LineCurve3,
  MeshBasicMaterial, MeshStandardMaterial, MeshPhysicalMaterial,
  PointsMaterial, SpriteMaterial,
  CanvasTexture, PMREMGenerator, CubeCamera, WebGLCubeRenderTarget,
  HemisphereLight, DirectionalLight, PointLight,
  Color, Vector2, Vector3, Quaternion, Euler, Matrix4, Box3,
  RepeatWrapping,
  SRGBColorSpace,
  DoubleSide, BackSide, NeutralToneMapping,
  PCFShadowMap,
  HalfFloatType,
  AdditiveBlending, NormalBlending,
} from 'three';
export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
