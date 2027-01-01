import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { PoseFrame } from "./poseReplayTypes";

const bones = [
  [11, 13, .046], [13, 15, .034], [12, 14, .046], [14, 16, .034],
  [23, 25, .065], [25, 27, .047], [27, 31, .038],
  [24, 26, .065], [26, 28, .047], [28, 32, .038],
] as const;
const jointIds = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const up = new THREE.Vector3(0, 1, 0);

function fitFrames(frames: PoseFrame[]) {
  const scale = frames.map(frame => frame.translationScale).sort((a, b) => a - b)[Math.floor(frames.length / 2)];
  const [originX, originY] = frames[0].imageHip;
  const bounds = new THREE.Box3();
  const samples = frames.map(({ time, points, imageHip }, index) => ({
    time,
    points: points.map((position, joint) => {
      const previous = frames[index - 1]?.points[joint] ?? position;
      const next = frames[index + 1]?.points[joint] ?? position;
      const point = new THREE.Vector3(
        .68 * position[0] + .16 * (previous[0] + next[0]) + (imageHip[0] - originX) * scale,
        .68 * position[1] + .16 * (previous[1] + next[1]) - (imageHip[1] - originY) * scale,
        .68 * position[2] + .16 * (previous[2] + next[2]),
      );
      bounds.expandByPoint(point);
      return point;
    }),
  }));
  return { bounds: bounds.expandByScalar(.12), samples };
}

export class PoseReplayRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, .02, 30);
  private controls: OrbitControls;
  private resizeObserver: ResizeObserver;
  private frameData: ReturnType<typeof fitFrames>;
  private position = Array.from({ length: 33 }, () => new THREE.Vector3());
  private direction = new THREE.Vector3();
  private hips = new THREE.Vector3();
  private shoulders = new THREE.Vector3();
  private neckPoint = new THREE.Vector3();
  private silhouette = new THREE.SphereGeometry(1, 18, 12);
  private cylinder = new THREE.CylinderGeometry(.9, 1, 1, 12);
  private body = new THREE.MeshStandardMaterial({ color: 0xa5e58c, roughness: .66 });
  private accent = new THREE.MeshStandardMaterial({ color: 0xe1f8c4, roughness: .63 });
  private joints: THREE.Mesh[];
  private segments: THREE.Mesh[];
  private head: THREE.Mesh;
  private chest: THREE.Mesh;
  private pelvis: THREE.Mesh;
  private torso: THREE.Mesh;
  private neck: THREE.Mesh;
  private lastTime = -1;

  constructor(private canvas: HTMLCanvasElement, frames: PoseFrame[]) {
    this.frameData = fitFrames(frames);
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const sunlight = new THREE.DirectionalLight(0xf5ffec, 2.6);
    sunlight.position.set(2, 4, 5);
    this.scene.add(new THREE.HemisphereLight(0xeefdeb, 0x698975, 1.9), sunlight);
    this.joints = jointIds.map(() => this.mesh(this.silhouette, this.accent));
    this.segments = bones.map(() => this.mesh(this.cylinder));
    this.head = this.mesh(this.silhouette);
    this.chest = this.mesh(this.silhouette);
    this.pelvis = this.mesh(this.silhouette);
    this.torso = this.mesh(this.silhouette);
    this.neck = this.mesh(this.cylinder);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.minDistance = .65;
    this.controls.maxDistance = 12;
    this.frameData.bounds.getCenter(this.controls.target);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(.2, .1, 3));
    this.controls.update();
    this.controls.addEventListener("change", this.draw);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.seek(0);
  }

  private mesh(geometry: THREE.BufferGeometry, material = this.body) {
    const mesh = new THREE.Mesh(geometry, material);
    this.scene.add(mesh);
    return mesh;
  }

  private draw = () => this.renderer.render(this.scene, this.camera);

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const sphere = this.frameData.bounds.getBoundingSphere(new THREE.Sphere());
    const angle = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const halfView = Math.min(angle, Math.atan(Math.tan(angle) * this.camera.aspect));
    this.camera.position.sub(this.controls.target).setLength(sphere.radius / Math.sin(halfView)).add(this.controls.target);
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private bone(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3, width: number, depth = width, lengthScale = 1) {
    this.direction.subVectors(end, start);
    mesh.position.copy(start).lerp(end, .5);
    mesh.scale.set(width, Math.max(.001, this.direction.length() * lengthScale), depth);
    mesh.quaternion.setFromUnitVectors(up, this.direction.normalize());
  }

  seek(time: number) {
    if (time === this.lastTime) return;
    const { samples } = this.frameData;
    const found = samples.findIndex(frame => frame.time >= time);
    const index = found < 0 ? samples.length - 1 : found;
    this.lastTime = time;
    const start = samples[Math.max(0, index - 1)];
    const end = samples[index];
    const span = end.time - start.time;
    const ratio = span ? THREE.MathUtils.clamp((time - start.time) / span, 0, 1) : 0;
    const points = this.position;
    points.forEach((point, joint) => point.copy(start.points[joint]).lerp(end.points[joint], ratio));

    bones.forEach(([from, to, radius], i) => this.bone(this.segments[i], points[from], points[to], radius));
    jointIds.forEach((joint, i) => {
      this.joints[i].position.copy(points[joint]);
      this.joints[i].scale.setScalar(joint === 25 || joint === 26 ? .049 : .033);
    });
    this.hips.copy(points[23]).lerp(points[24], .5);
    this.shoulders.copy(points[11]).lerp(points[12], .5);
    this.head.position.copy(points[7]).lerp(points[8], .5).lerp(points[0], .15);
    this.head.scale.set(.082, .106, .086);
    this.neckPoint.copy(this.head.position).lerp(this.shoulders, .23);
    this.bone(this.neck, this.shoulders, this.neckPoint, .042);
    const torsoWidth = THREE.MathUtils.clamp(points[11].distanceTo(points[12]) * .35, .073, .15);
    this.bone(this.torso, this.hips, this.shoulders, torsoWidth, .095, .63);
    this.bone(this.chest, points[11], points[12], .076, .091, .63);
    this.bone(this.pelvis, points[23], points[24], .081, .089, .70);
    this.draw();
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.silhouette.dispose();
    this.cylinder.dispose();
    this.body.dispose();
    this.accent.dispose();
    this.renderer.dispose();
  }
}
