import { useEffect, useRef } from "react";
import * as THREE from "three";
import { prefersReducedMotion } from "@/lib/motion";

/**
 * The home screen's 3D background: a slowly turning cloud of server nodes joined by
 * links, with small packets of light travelling along them.
 *
 * Loaded lazily (Three.js is a separate chunk) and only mounted on the home screen,
 * so it costs nothing while you work in a terminal. It pauses whenever the window is
 * hidden, and draws a single still frame when the OS asks for reduced motion.
 */

const NODE_COUNT = 90;
const LINK_DISTANCE = 1.5;
const PACKET_COUNT = 10;
const MAX_PIXEL_RATIO = 1.5;

function cssColor(name: string): THREE.Color {
  const rgb = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number);
  return rgb.length === 3 && rgb.every((n) => Number.isFinite(n))
    ? new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255)
    : new THREE.Color("#5865F2");
}

function isLightTheme(): boolean {
  return !document.documentElement.classList.contains("dark");
}

/** A soft round dot, used as the texture for nodes and packets. */
function dotTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Points spread through a flattened sphere, a little denser towards the middle. */
function makeNodes(): THREE.Vector3[] {
  const nodes: THREE.Vector3[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const u = Math.random() * 2 - 1;
    const theta = Math.random() * Math.PI * 2;
    const r = 3.2 * Math.cbrt(Math.random() * 0.85 + 0.15);
    const s = Math.sqrt(1 - u * u);
    nodes.push(new THREE.Vector3(r * s * Math.cos(theta) * 1.9, r * u * 0.75, r * s * Math.sin(theta)));
  }
  return nodes;
}

export default function NetworkBackground() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      return; // No WebGL: the home screen simply has no background.
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.opacity = "0";
    renderer.domElement.style.transition = "opacity 900ms ease-out";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 8.5);
    const world = new THREE.Group();
    scene.add(world);

    // ---- nodes and links ----
    const nodes = makeNodes();
    const links: [number, number][] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodes[i].distanceTo(nodes[j]) < LINK_DISTANCE) links.push([i, j]);
      }
    }

    const texture = dotTexture();
    const nodeGeometry = new THREE.BufferGeometry().setFromPoints(nodes);
    const nodeColors = new Float32Array(nodes.length * 3);
    nodeGeometry.setAttribute("color", new THREE.BufferAttribute(nodeColors, 3));
    const nodeMaterial = new THREE.PointsMaterial({
      size: 0.22,
      map: texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    world.add(new THREE.Points(nodeGeometry, nodeMaterial));

    const linkPositions = new Float32Array(links.length * 6);
    links.forEach(([a, b], k) => {
      nodes[a].toArray(linkPositions, k * 6);
      nodes[b].toArray(linkPositions, k * 6 + 3);
    });
    const linkGeometry = new THREE.BufferGeometry();
    linkGeometry.setAttribute("position", new THREE.BufferAttribute(linkPositions, 3));
    const linkMaterial = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });
    world.add(new THREE.LineSegments(linkGeometry, linkMaterial));

    // ---- packets travelling along links ----
    const packets = Array.from({ length: PACKET_COUNT }, () => ({
      link: Math.floor(Math.random() * Math.max(1, links.length)),
      t: Math.random(),
      speed: 0.25 + Math.random() * 0.35,
    }));
    const packetPositions = new Float32Array(PACKET_COUNT * 3);
    const packetGeometry = new THREE.BufferGeometry();
    packetGeometry.setAttribute("position", new THREE.BufferAttribute(packetPositions, 3));
    const packetMaterial = new THREE.PointsMaterial({ size: 0.2, map: texture, transparent: true, depthWrite: false });
    if (links.length > 0) world.add(new THREE.Points(packetGeometry, packetMaterial));

    // Loop state, declared before any observer callback can read it.
    const still = prefersReducedMotion();
    let running = false;
    let frame = 0;

    // ---- colours follow the theme, frame by frame while it fades (motion.ts) ----
    const applyTheme = () => {
      const light = isLightTheme();
      const accent = cssColor("--nex-accent");
      const primary = cssColor("--nex-primary");
      nodes.forEach((_, i) => {
        // Mix from indigo (back) to cyan (front) for a sense of depth.
        const mix = (nodes[i].z + 3.2) / 6.4;
        primary.clone().lerp(accent, mix).toArray(nodeColors, i * 3);
      });
      nodeGeometry.attributes.color.needsUpdate = true;
      const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      for (const m of [nodeMaterial, linkMaterial, packetMaterial]) m.blending = blending;
      nodeMaterial.opacity = light ? 0.55 : 0.9;
      linkMaterial.color = primary;
      linkMaterial.opacity = light ? 0.14 : 0.22;
      packetMaterial.color = accent;
      packetMaterial.opacity = light ? 0.8 : 1;
      for (const m of [nodeMaterial, linkMaterial, packetMaterial]) m.needsUpdate = true;
    };
    applyTheme();
    const themeObserver = new MutationObserver(() => {
      applyTheme();
      if (!running) render(0);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });

    // ---- size ----
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // Resizing clears the canvas: redraw at once, or it flickers while the sidebar animates.
      render(0);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    // ---- pointer parallax ----
    const pointer = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    // ---- loop ----
    let last = performance.now();
    let spin = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();

    function render(dt: number) {
      spin += dt * 0.045;
      world.rotation.y = spin + pointer.x * 0.18;
      world.rotation.x += ((pointer.y * 0.12 + Math.sin(spin * 0.7) * 0.08) - world.rotation.x) * Math.min(1, dt * 2);
      packets.forEach((p, i) => {
        p.t += dt * p.speed;
        if (p.t >= 1) {
          p.t = 0;
          p.link = Math.floor(Math.random() * links.length);
        }
        const [ia, ib] = links[p.link] ?? [0, 0];
        a.copy(nodes[ia]);
        b.copy(nodes[ib]);
        a.lerp(b, p.t).toArray(packetPositions, i * 3);
      });
      packetGeometry.attributes.position.needsUpdate = true;
      renderer.render(scene, camera);
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      render(dt);
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (running || still) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(frame);
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVisibility);

    resize();
    render(0);
    requestAnimationFrame(() => (renderer.domElement.style.opacity = "1"));
    if (!document.hidden) start();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointerMove);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      for (const g of [nodeGeometry, linkGeometry, packetGeometry]) g.dispose();
      for (const m of [nodeMaterial, linkMaterial, packetMaterial]) m.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={hostRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" />;
}
