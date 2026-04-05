import React, { useRef, useMemo, useEffect } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Sparkles, Grid } from "@react-three/drei";
import * as THREE from "three";

function Crystal({ position, speed = 1, color = "#FF5C00", scale = 1 }) {
  const mesh = useRef();
  useFrame(({ clock }) => {
    mesh.current.rotation.x += 0.004 * speed;
    mesh.current.rotation.y += 0.007 * speed;
    mesh.current.position.y = position[1] + Math.sin(clock.elapsedTime * speed * 0.4) * 0.35;
  });
  return (
    <mesh ref={mesh} position={position} scale={scale}>
      <octahedronGeometry args={[1, 0]} />
      <meshBasicMaterial color={color} wireframe transparent opacity={0.25} />
    </mesh>
  );
}

function EnergyRing({ position, radius = 5, color = "#C84BEA", tiltZ = 0 }) {
  const mesh = useRef();
  useFrame(({ clock }) => {
    mesh.current.rotation.z = tiltZ + clock.elapsedTime * 0.12;
    mesh.current.rotation.x = Math.PI / 2 + Math.sin(clock.elapsedTime * 0.25) * 0.06;
  });
  return (
    <mesh ref={mesh} position={position}>
      <torusGeometry args={[radius, 0.018, 12, 100]} />
      <meshBasicMaterial color={color} transparent opacity={0.18} />
    </mesh>
  );
}

function DataNode({ position, color = "#E8366B" }) {
  const mesh = useRef();
  useFrame(({ clock }) => {
    mesh.current.rotation.y += 0.012;
    mesh.current.position.y = position[1] + Math.sin(clock.elapsedTime * 0.9 + position[0]) * 0.22;
  });
  return (
    <mesh ref={mesh} position={position}>
      <icosahedronGeometry args={[0.32, 0]} />
      <meshBasicMaterial color={color} wireframe transparent opacity={0.22} />
    </mesh>
  );
}

function ScanBeam({ z = -10, color = "#FFCA5C", offset = 0 }) {
  const mesh = useRef();
  useFrame(({ clock }) => {
    mesh.current.position.y = -7 + ((clock.elapsedTime * 1.2 + offset) % 16);
    mesh.current.material.opacity = 0.03 + Math.sin(clock.elapsedTime * 1.8 + offset) * 0.015;
  });
  return (
    <mesh ref={mesh} position={[0, -7, z]} rotation={[Math.PI / 2, 0, 0]}>
      <planeGeometry args={[60, 0.6]} />
      <meshBasicMaterial color={color} transparent opacity={0.04} side={THREE.DoubleSide} />
    </mesh>
  );
}

function DataStream({ x, color = "#FF5C00" }) {
  const count = 18;
  const posArr = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3]     = x + (Math.random() - 0.5) * 0.4;
      arr[i * 3 + 1] = Math.random() * 20 - 10;
      arr[i * 3 + 2] = Math.random() * -18 - 2;
    }
    return arr;
  }, [x]);

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(posArr.slice(), 3));
    return g;
  }, [posArr]);

  const ref = useRef();
  useFrame(() => {
    const pos = ref.current.geometry.attributes.position;
    for (let i = 0; i < count; i++) {
      const y = pos.getY(i) - 0.045;
      pos.setY(i, y < -10 ? 10 : y);
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial color={color} size={0.055} transparent opacity={0.2} />
    </points>
  );
}

function OuterRing() {
  const mesh = useRef();
  useFrame(({ clock }) => {
    mesh.current.rotation.z = clock.elapsedTime * 0.06;
    mesh.current.rotation.x = 0.2 + Math.sin(clock.elapsedTime * 0.15) * 0.05;
  });
  return (
    <mesh ref={mesh} position={[0, -1, -14]}>
      <torusGeometry args={[14, 0.04, 8, 6]} />
      <meshBasicMaterial color="#C84BEA" transparent opacity={0.08} />
    </mesh>
  );
}

function ClearColor({ color }) {
  const { gl } = useThree();
  useEffect(() => { gl.setClearColor(color, 1); }, [gl, color]);
  return null;
}

function Scene() {
  const c1 = "#FF5C00";
  const c2 = "#FF8C42";
  const c3 = "#C84BEA";
  const c4 = "#E8366B";

  return (
    <>
      <ClearColor color="#FFF8F0" />

      <Sparkles count={120} scale={[28, 18, 18]} size={0.45} speed={0.12} opacity={0.18} color={c1} position={[0, 0, -4]} />
      <Sparkles count={60}  scale={[22, 14, 14]} size={0.35} speed={0.08} opacity={0.12} color={c3} position={[0, 3, -7]} />

      <Crystal position={[-9, 3, -8]}  speed={0.6}  color={c1} scale={0.9} />
      <Crystal position={[11, 2, -10]} speed={1.1}  color={c3} scale={0.7} />
      <Crystal position={[-13, 0, -6]} speed={0.45} color={c2} scale={1.3} />
      <Crystal position={[7, -1, -7]}  speed={0.85} color={c4} scale={0.55} />
      <Crystal position={[0, 5, -12]}  speed={0.7}  color={c1} scale={0.6} />

      <EnergyRing position={[0, -2, -12]}  radius={9}   color={c3} tiltZ={0.3} />
      <EnergyRing position={[-4, 0, -9]}   radius={4.5} color={c1} tiltZ={0.8} />
      <EnergyRing position={[6, 1, -10]}   radius={3}   color={c4} tiltZ={-0.5} />

      <OuterRing />

      <DataNode position={[-6, 2, -4]}  color={c2} />
      <DataNode position={[8, 0, -5]}   color={c3} />
      <DataNode position={[-3, -1, -3]} color={c4} />
      <DataNode position={[4, 3, -6]}   color={c1} />

      <ScanBeam z={-8}  color={c2} offset={0} />
      <ScanBeam z={-15} color={c4} offset={7} />

      <DataStream x={-14} color={c1} />
      <DataStream x={14}  color={c3} />
      <DataStream x={-18} color={c4} />

      <Grid
        position={[0, -5, 0]}
        args={[60, 60]}
        cellSize={2}
        cellThickness={0.4}
        cellColor="#f0dcc8"
        sectionSize={8}
        sectionThickness={0.8}
        sectionColor="#e8c8a8"
        fadeDistance={40}
        fadeStrength={2}
        infiniteGrid
      />
    </>
  );
}

export default function SceneBackground({ rexStatus = "idle" }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 0, pointerEvents: "none", background: "#FFF8F0" }}>
      <Canvas
        camera={{ position: [0, 3, 12], fov: 55 }}
        gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
        dpr={[1, 1.5]}
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <Scene rexStatus={rexStatus} />
      </Canvas>
    </div>
  );
}
