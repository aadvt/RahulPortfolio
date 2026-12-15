'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useCursor } from '@react-three/drei';
import * as THREE from 'three';
import { ENVELOPE as E } from '../spec';
import { useStudioUI } from '../stops';

const w = E.width / 2;
const h = E.height / 2;

function fold(...points: number[][]) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

const flap = fold([-w, 0], [0, -0.111], [w, 0]);
const left = fold([-w, -h], [-w, h], [0, -0.023], [0, -h]);
const right = fold([w, -h], [w, h], [0, -0.023], [0, -h]);
const pocket = fold([-w, -h], [-0.025, -0.014], [0.025, -0.014], [w, -h]);

function print(seal: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = seal ? 128 : 1024;
  canvas.height = seal ? 128 : 600;
  const ctx = canvas.getContext('2d')!;
  if (seal) {
    ctx.fillStyle = '#99091b';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffd9a4';
    ctx.font = 'italic bold 86px Georgia, serif';
    ctx.fillText('R', 33, 92);
  } else {
    ctx.fillStyle = '#fff9ed';
    ctx.fillRect(0, 0, 1024, 600);
    ctx.fillStyle = '#2e2220';
    ctx.font = 'italic bold 92px Georgia, serif';
    ctx.fillText('Dear Rahul,', 66, 150);
    ctx.fillStyle = '#bbaea2';
    for (let y = 230; y < 600; y += 86) ctx.fillRect(66, y, 892, 3);

    // A perforated studio stamp and a cancelled postmark.
    ctx.save();
    ctx.translate(880, 120);
    ctx.rotate(0.1);
    ctx.fillStyle = '#ca1726';
    ctx.fillRect(-69, -85, 138, 170);
    ctx.strokeStyle = '#fff9ed';
    ctx.lineWidth = 12;
    ctx.setLineDash([8, 8]);
    ctx.strokeRect(-69, -85, 138, 170);
    ctx.fillStyle = '#fff9ed';
    ctx.font = 'bold 96px Georgia, serif';
    ctx.fillText('R', -36, 31);
    ctx.restore();
    ctx.strokeStyle = '#302429aa';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(752, 129, 56, 0, Math.PI * 2);
    for (let i = 0; i < 3; i++) {
      const y = 116 + 14 * i;
      ctx.moveTo(664, y);
      ctx.bezierCurveTo(722, y - 42, 770, y + 42, 841, y);
    }
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export default function Envelope() {
  const active = useStudioUI(s => s.presented === 'contact' && !s.listOpen && !s.writing);
  const [hover, setHover] = useState(false);
  useCursor(active && hover);
  const lid = useRef<THREE.Group>(null);
  const letter = useRef<THREE.Mesh>(null);
  const progress = useRef(0);
  const paper = useMemo(() => print(false), []);
  const monogram = useMemo(() => print(true), []);
  useEffect(() => () => { paper.dispose(); monogram.dispose(); }, [paper, monogram]);
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);

  useFrame((_, dt) => {
    const target = useStudioUI.getState().presented === 'contact' ? 1 : 0;
    const p = progress.current;
    if (p === target && !target) return;
    const t = progress.current = reduced.matches ? target :
      THREE.MathUtils.clamp(p + dt * (target ? 0.95 : -1.8), 0, 1);
    // The flap clears the paper first. Reversing the same timeline tucks it away.
    const open = THREE.MathUtils.smoothstep(t, 0, 0.48);
    lid.current!.rotation.x = -Math.PI * open;
    lid.current!.position.z = 0.006 - 0.0048 * open;
    const lift = THREE.MathUtils.smoothstep(t, 0.38, 1);
    const y = (0.12 + (hover && active && !reduced.matches ? 0.008 : 0)) * lift;
    letter.current!.position.y = reduced.matches || !t ? y : THREE.MathUtils.damp(letter.current!.position.y, y, 25, dt);
  });

  return (
    <group name="Studio envelope" position={[E.x, E.y, E.z]} rotation={[-1.42, 0.05, -0.07]}
      userData={{ noBake: true }}
      onPointerOver={() => setHover(true)} onPointerOut={() => setHover(false)}
      onClick={e => {
        if (!active || e.delta > 6) return;
        e.stopPropagation();
        useStudioUI.setState({ writing: true });
      }}>
      <mesh position={[0, -0.004, -0.002]}>
        <planeGeometry args={[E.width + 0.009, E.height + 0.009]} />
        <meshBasicMaterial color="#120910" transparent opacity={0.38} depthWrite={false} />
      </mesh>
      <mesh>
        <boxGeometry args={[E.width, E.height, 0.002]} />
        <meshStandardMaterial color="#ad8264" />
      </mesh>
      <group ref={lid} position={[0, h, 0.006]}>
        <mesh>
          <shapeGeometry args={[flap]} />
          <meshStandardMaterial color="#f5dfb9" side={THREE.DoubleSide} />
        </mesh>
      </group>
      <mesh ref={letter} position={[0, 0, 0.0025]}>
        <planeGeometry args={[E.width - 0.018, E.height - 0.014]} />
        <meshBasicMaterial map={paper} toneMapped={false} />
      </mesh>
      {[left, right, pocket].map((shape, i) => (
        <mesh key={i} position={[0, 0, 0.003 + i * 0.0007]}>
          <shapeGeometry args={[shape]} />
          <meshStandardMaterial color={['#dec29a', '#d0af89', '#f5dab1'][i]} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <group position={[0, -0.025, 0.007]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.023, 0.025, 0.005, 48]} />
          <meshStandardMaterial color="#9b0317" roughness={0.36} />
        </mesh>
        <mesh position={[0, 0, 0.003]}>
          <torusGeometry args={[0.021, 0.0022, 8, 48]} />
          <meshStandardMaterial color="#d10e21" roughness={0.26} />
        </mesh>
        <mesh position={[0, 0, 0.0026]}>
          <circleGeometry args={[0.02, 48]} />
          <meshBasicMaterial map={monogram} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
