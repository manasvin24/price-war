import React, { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Sparkles } from "@react-three/drei";
import { usePriceWar } from "../../context/PriceWarContext";

function Head({ active, done }) {
  const head = useRef();
  const visorColor = done ? "#16a34a" : active ? "#FF8C42" : "#FF5C00";

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    head.current.rotation.y = Math.sin(t * 0.7) * 0.18;
    head.current.rotation.z = Math.sin(t * 0.5) * 0.05;
  });

  return (
    <group ref={head} position={[0, 1.05, 0]}>
      <mesh>
        <boxGeometry args={[0.72, 0.58, 0.62]} />
        <meshStandardMaterial color="#f5e6d3" metalness={0.3} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.32, 0]}>
        <boxGeometry args={[0.5, 0.08, 0.45]} />
        <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
      </mesh>
      <mesh position={[0.18, 0.52, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 0.3, 8]} />
        <meshStandardMaterial color="#f5e6d3" metalness={0.3} roughness={0.6} />
      </mesh>
      <mesh position={[0.18, 0.68, 0]}>
        <sphereGeometry args={[0.045, 8, 8]} />
        <meshBasicMaterial color={visorColor} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.37, 0, 0]}>
          <boxGeometry args={[0.04, 0.28, 0.4]} />
          <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
        </mesh>
      ))}
      <mesh position={[0, 0.04, 0.32]}>
        <boxGeometry args={[0.52, 0.2, 0.02]} />
        <meshBasicMaterial color={visorColor} transparent opacity={0.9} />
      </mesh>
      {[-0.14, 0.14].map((x) => (
        <mesh key={x} position={[x, 0.05, 0.325]}>
          <sphereGeometry args={[0.055, 8, 8]} />
          <meshBasicMaterial color={visorColor} />
        </mesh>
      ))}
      <mesh position={[0, -0.22, 0.31]}>
        <boxGeometry args={[0.36, 0.1, 0.02]} />
        <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
      </mesh>
    </group>
  );
}

function Body({ active, done }) {
  const coreRef = useRef();
  const coreColor = done ? "#16a34a" : active ? "#FF8C42" : "#FF5C00";

  useFrame(() => {
    if (coreRef.current) {
      coreRef.current.rotation.y += 0.025;
      coreRef.current.rotation.x += 0.018;
    }
  });

  return (
    <group position={[0, 0.1, 0]}>
      <mesh>
        <boxGeometry args={[1.1, 0.9, 0.75]} />
        <meshStandardMaterial color="#f5e6d3" metalness={0.3} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.1, 0.39]}>
        <boxGeometry args={[0.72, 0.5, 0.04]} />
        <meshStandardMaterial color="#ffe8d6" metalness={0.2} roughness={0.5} emissive="#ffcca0" emissiveIntensity={0.15} />
      </mesh>
      <mesh ref={coreRef} position={[0, 0.05, 0.41]}>
        <icosahedronGeometry args={[0.15, 1]} />
        <meshBasicMaterial color={coreColor} wireframe />
      </mesh>
      {[-0.65, 0.65].map((x) => (
        <mesh key={x} position={[x, 0.28, 0]}>
          <boxGeometry args={[0.22, 0.22, 0.8]} />
          <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
        </mesh>
      ))}
      {[-0.3, 0, 0.3].map((x) => (
        <mesh key={x} position={[x, -0.32, 0.4]}>
          <boxGeometry args={[0.06, 0.1, 0.02]} />
          <meshBasicMaterial color={coreColor} transparent opacity={0.8} />
        </mesh>
      ))}
      <mesh position={[0, -0.48, 0]}>
        <boxGeometry args={[1.1, 0.08, 0.76]} />
        <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
      </mesh>
    </group>
  );
}

function Arms({ active }) {
  const lArmRef = useRef();
  const rArmRef = useRef();

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (active) {
      lArmRef.current.rotation.z = 0.5 + Math.sin(t * 6) * 0.4;
      rArmRef.current.rotation.z = -0.5 - Math.sin(t * 6 + Math.PI) * 0.4;
    } else {
      lArmRef.current.rotation.z = 0.15 + Math.sin(t * 1.2) * 0.07;
      rArmRef.current.rotation.z = -0.15 - Math.sin(t * 1.2 + 0.5) * 0.07;
    }
  });

  const armMat = <meshStandardMaterial color="#f5e6d3" metalness={0.3} roughness={0.6} />;
  const darkMat = <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />;
  const lGlow = <meshBasicMaterial color="#FF8C42" transparent opacity={0.9} />;
  const rGlow = <meshBasicMaterial color="#C84BEA" transparent opacity={0.9} />;

  return (
    <>
      <group ref={lArmRef} position={[-0.72, 0.1, 0]}>
        <mesh position={[0, -0.3, 0]}><cylinderGeometry args={[0.1, 0.08, 0.6, 10]} />{armMat}</mesh>
        <mesh position={[0, -0.62, 0]}><sphereGeometry args={[0.1, 10, 10]} />{darkMat}</mesh>
        <mesh position={[0, -0.9, 0]}><cylinderGeometry args={[0.085, 0.1, 0.55, 10]} />{armMat}</mesh>
        <mesh position={[0, -1.2, 0]}><boxGeometry args={[0.22, 0.22, 0.22]} />{darkMat}</mesh>
        <mesh position={[0, -1.2, 0.12]}><boxGeometry args={[0.16, 0.06, 0.02]} />{lGlow}</mesh>
      </group>
      <group ref={rArmRef} position={[0.72, 0.1, 0]}>
        <mesh position={[0, -0.3, 0]}><cylinderGeometry args={[0.1, 0.08, 0.6, 10]} />{armMat}</mesh>
        <mesh position={[0, -0.62, 0]}><sphereGeometry args={[0.1, 10, 10]} />{darkMat}</mesh>
        <mesh position={[0, -0.9, 0]}><cylinderGeometry args={[0.085, 0.1, 0.55, 10]} />{armMat}</mesh>
        <mesh position={[0, -1.2, 0]}><boxGeometry args={[0.22, 0.22, 0.22]} />{darkMat}</mesh>
        <mesh position={[0, -1.2, 0.12]}><boxGeometry args={[0.16, 0.06, 0.02]} />{rGlow}</mesh>
      </group>
    </>
  );
}

function Legs() {
  return (
    <group position={[0, -0.45, 0]}>
      {[-0.28, 0.28].map((x) => (
        <group key={x}>
          <mesh position={[x, -0.3, 0]}>
            <cylinderGeometry args={[0.14, 0.18, 0.6, 10]} />
            <meshStandardMaterial color="#f5e6d3" metalness={0.3} roughness={0.6} />
          </mesh>
          <mesh position={[x, -0.65, 0]}>
            <cylinderGeometry args={[0.18, 0.1, 0.22, 10]} />
            <meshBasicMaterial color="#C84BEA" transparent opacity={0.75} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -0.42, 0]}>
        <cylinderGeometry args={[0.22, 0.14, 0.2, 12]} />
        <meshStandardMaterial color="#e8d4c0" metalness={0.35} roughness={0.5} />
      </mesh>
    </group>
  );
}

function OrbitRing({ active, done }) {
  const ref = useRef();
  const color = done ? "#16a34a" : active ? "#FF8C42" : "#FF5C00";

  useFrame(({ clock }) => {
    ref.current.rotation.z = clock.elapsedTime * (active ? 1.5 : 0.6);
    ref.current.rotation.x = Math.PI / 6 + Math.sin(clock.elapsedTime * 0.5) * 0.1;
  });

  return (
    <mesh ref={ref}>
      <torusGeometry args={[1.5, 0.012, 8, 80]} />
      <meshBasicMaterial color={color} transparent opacity={active ? 0.5 : 0.3} />
    </mesh>
  );
}

function Bot({ rexStatus, checkoutStatus }) {
  const group = useRef();
  const active = rexStatus === "active" || checkoutStatus === "FILLING" || checkoutStatus === "SEARCHING";
  const done   = rexStatus === "done"   || checkoutStatus === "CONFIRMED" || checkoutStatus === "VERIFIED";

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (active) {
      group.current.position.y = Math.sin(t * 5) * 0.1;
      group.current.rotation.y = Math.sin(t * 2.5) * 0.18;
    } else if (done) {
      group.current.position.y = Math.sin(t * 1.2) * 0.08;
      group.current.rotation.y += 0.006;
    } else {
      group.current.position.y = Math.sin(t * 1.0) * 0.1;
      group.current.rotation.y = Math.sin(t * 0.55) * 0.1;
    }
  });

  return (
    <group ref={group} position={[0, 0.2, 0]}>
      <Head active={active} done={done} />
      <Body active={active} done={done} />
      <Arms active={active} />
      <Legs />
      <OrbitRing active={active} done={done} />
      <Sparkles
        count={active ? 40 : 15}
        scale={2.8}
        size={active ? 1.0 : 0.5}
        speed={active ? 0.4 : 0.12}
        opacity={active ? 0.5 : 0.2}
        color={done ? "#16a34a" : active ? "#FF8C42" : "#FF5C00"}
      />
      <pointLight
        position={[0, 0.5, 1.2]}
        color={done ? "#16a34a" : active ? "#FF8C42" : "#FF5C00"}
        intensity={active ? 1.2 : 0.6}
        distance={4}
      />
    </group>
  );
}

function StatusLabel({ rexStatus, checkoutStatus }) {
  const active = rexStatus === "active" || checkoutStatus === "FILLING" || checkoutStatus === "SEARCHING";
  const done   = rexStatus === "done"   || checkoutStatus === "CONFIRMED" || checkoutStatus === "VERIFIED";
  const label  = active ? "ACTIVE" : done ? "DONE" : "IDLE";
  const color  = active ? "#FF8C42" : done ? "#16a34a" : "#999999";

  return (
    <div style={{
      position: "absolute",
      bottom: 8,
      left: 0,
      right: 0,
      textAlign: "center",
      fontFamily: "'Satoshi', sans-serif",
      fontSize: "calc(8px + var(--font-bump))",
      fontWeight: 700,
      letterSpacing: "0.2em",
      color,
      userSelect: "none",
      pointerEvents: "none",
    }}>
      REX · {label}
    </div>
  );
}

export default function RexBot() {
  const { state } = usePriceWar();
  const { rexStatus, checkoutStatus } = state;

  return (
    <div style={{
      position: "fixed",
      bottom: 24,
      right: 24,
      width: 170,
      height: 210,
      zIndex: 20,
      pointerEvents: "none",
    }}>
      <Canvas
        camera={{ position: [0, 0.5, 5.5], fov: 40 }}
        gl={{ antialias: true, alpha: true }}
        style={{ width: "100%", height: "100%", display: "block", background: "transparent" }}
      >
        <ambientLight intensity={0.4} />
        <pointLight position={[3, 4, 3]} intensity={0.8} color="#FF5C00" />
        <pointLight position={[-3, 2, 3]} intensity={0.5} color="#C84BEA" />
        <Bot rexStatus={rexStatus} checkoutStatus={checkoutStatus} />
      </Canvas>
      <StatusLabel rexStatus={rexStatus} checkoutStatus={checkoutStatus} />
    </div>
  );
}
