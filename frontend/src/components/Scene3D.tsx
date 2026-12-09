import React, { Component, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Line, OrbitControls, Float, Text } from '@react-three/drei'
import * as THREE from 'three'
import type { EventType } from '../types'

interface Scene3DProps {
  lastEventType: EventType | null
  pulseKey: number
}

interface ErrorBoundaryState {
  hasError: boolean
}

class CanvasErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center rounded-xl border border-white/10 bg-[#0d0d10] p-6 text-center">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-zinc-400">
              WebGL Topology Fallback
            </p>
            <p className="mt-1 text-sm text-zinc-500">
              3D Neural Pipeline is active in headless fallback mode.
            </p>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

const PACKET_COUNT = 72

const CLIENT_POS = new THREE.Vector3(-4.2, 0, 0)
const SHIELD_POS = new THREE.Vector3(0, 0, 0)
const INFERENCE_NODES = [
  new THREE.Vector3(4.2, 1.6, -1.0),
  new THREE.Vector3(4.2, 0.0, 0.9),
  new THREE.Vector3(4.2, -1.6, -0.6),
]

function buildCurves(): THREE.CatmullRomCurve3[] {
  return INFERENCE_NODES.map((target, idx) => {
    const midY = idx === 0 ? 0.9 : idx === 2 ? -0.9 : 0.15
    return new THREE.CatmullRomCurve3([
      CLIENT_POS.clone(),
      new THREE.Vector3(-2.1, midY * 0.4, 0.4),
      SHIELD_POS.clone(),
      new THREE.Vector3(2.1, midY * 0.8, target.z * 0.5),
      target.clone(),
    ])
  })
}

function InstancedPackets({
  curves,
  lastEventType,
}: {
  curves: THREE.CatmullRomCurve3[]
  lastEventType: EventType | null
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const color = useMemo(() => new THREE.Color(), [])

  const packetMeta = useMemo(
    () =>
      Array.from({ length: PACKET_COUNT }, (_, i) => ({
        curveIdx: i % curves.length,
        offset: (i / PACKET_COUNT) * 1.0,
        speed: 0.22 + (i % 5) * 0.035,
        scale: 0.075 + (i % 3) * 0.015,
      })),
    [curves.length],
  )

  useFrame(({ clock }) => {
    const mesh = meshRef.current
    if (!mesh) return
    const elapsed = clock.getElapsedTime()

    for (let i = 0; i < PACKET_COUNT; i++) {
      const p = packetMeta[i]
      const t = (elapsed * p.speed + p.offset) % 1.0
      const isAlert =
        lastEventType === 'blocked_injection' || lastEventType === 'rate_limited'
      const isCache = lastEventType === 'cache_hit'
      const isPii = lastEventType === 'pii_redacted'

      // Blocked/cached packets short-circuit at the Shield node (t <= 0.5)
      const effectiveT = isAlert && i % 2 === 0 ? Math.min(t, 0.49) : t
      const pos = curves[p.curveIdx].getPointAt(effectiveT)
      dummy.position.copy(pos)
      const pulse = 1 + Math.sin(elapsed * 6 + i) * 0.2
      dummy.scale.setScalar(p.scale * pulse)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)

      if (isAlert && effectiveT >= 0.42) {
        color.set('#f43f5e') // crimson
      } else if (isCache) {
        color.set('#10b981') // emerald
      } else if (isPii) {
        color.set('#f59e0b') // amber
      } else {
        color.set(effectiveT < 0.5 ? '#38bdf8' : '#34d399')
      }
      mesh.setColorAt(i, color)
    }

    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, PACKET_COUNT]}>
      <sphereGeometry args={[1, 12, 12]} />
      <meshStandardMaterial
        roughness={0.2}
        metalness={0.3}
        emissive="#111827"
        emissiveIntensity={0.6}
      />
    </instancedMesh>
  )
}

function TopologyScene({ lastEventType }: { lastEventType: EventType | null }) {
  const curves = useMemo(() => buildCurves(), [])
  const shieldRef = useRef<THREE.Mesh>(null)

  const shieldColor =
    lastEventType === 'blocked_injection' || lastEventType === 'rate_limited'
      ? '#f43f5e'
      : lastEventType === 'cache_hit'
        ? '#10b981'
        : lastEventType === 'pii_redacted'
          ? '#f59e0b'
          : '#38bdf8'

  useFrame(({ clock }) => {
    if (shieldRef.current) {
      shieldRef.current.rotation.y = clock.getElapsedTime() * 0.45
      shieldRef.current.rotation.x = Math.sin(clock.getElapsedTime() * 0.3) * 0.15
    }
  })

  return (
    <>
      <color attach="background" args={['#09090B']} />
      <ambientLight intensity={0.6} />
      <pointLight position={[0, 4, 4]} intensity={1.8} color={shieldColor} />
      <pointLight position={[-5, -2, 3]} intensity={1.1} color="#38bdf8" />
      <pointLight position={[5, 2, -2]} intensity={1.1} color="#10b981" />

      {/* Spline connections */}
      {curves.map((curve, idx) => (
        <Line
          key={idx}
          points={curve.getPoints(48)}
          color={shieldColor}
          lineWidth={1.25}
          transparent
          opacity={0.35}
        />
      ))}

      {/* Client Voice Ingress Node */}
      <Float speed={1.6} rotationIntensity={0.2} floatIntensity={0.2}>
        <group position={CLIENT_POS.toArray()}>
          <mesh>
            <octahedronGeometry args={[0.52, 0]} />
            <meshStandardMaterial
              color="#38bdf8"
              emissive="#0284c7"
              emissiveIntensity={0.5}
              wireframe
            />
          </mesh>
          <Text
            position={[0, -0.95, 0]}
            fontSize={0.22}
            color="#a1a1aa"
            anchorX="center"
          >
            BOLNA VOICE CLIENT
          </Text>
        </group>
      </Float>

      {/* Central Edge Shield & Semantic Cache Guard */}
      <group position={SHIELD_POS.toArray()}>
        <mesh ref={shieldRef}>
          <icosahedronGeometry args={[0.82, 1]} />
          <meshStandardMaterial
            color={shieldColor}
            emissive={shieldColor}
            emissiveIntensity={0.45}
            wireframe
          />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.42, 24, 24]} />
          <meshStandardMaterial
            color={shieldColor}
            emissive={shieldColor}
            emissiveIntensity={0.85}
            roughness={0.2}
          />
        </mesh>
        <Text
          position={[0, -1.25, 0]}
          fontSize={0.24}
          color="#f4f4f5"
          anchorX="center"
        >
          EDGE SHIELD + CACHE
        </Text>
      </group>

      {/* Upstream LLM Inference Nodes */}
      {INFERENCE_NODES.map((pos, idx) => (
        <Float key={idx} speed={1.4 + idx * 0.2} floatIntensity={0.18}>
          <group position={pos.toArray()}>
            <mesh>
              <boxGeometry args={[0.56, 0.56, 0.56]} />
              <meshStandardMaterial
                color="#10b981"
                emissive="#059669"
                emissiveIntensity={0.4}
                wireframe
              />
            </mesh>
            <Text
              position={[0, -0.68, 0]}
              fontSize={0.18}
              color="#a1a1aa"
              anchorX="center"
            >
              {`LLM NODE ${idx + 1}`}
            </Text>
          </group>
        </Float>
      ))}

      <InstancedPackets curves={curves} lastEventType={lastEventType} />
      <OrbitControls enablePan={false} minDistance={5} maxDistance={14} />
    </>
  )
}

export const Scene3D: React.FC<Scene3DProps> = ({ lastEventType }) => {
  return (
    <CanvasErrorBoundary>
      <div className="relative h-full w-full overflow-hidden rounded-xl border border-white/10 bg-[#09090B]">
        <Canvas camera={{ position: [0, 1.8, 8.6], fov: 45 }} dpr={[1, 2]}>
          <TopologyScene lastEventType={lastEventType} />
        </Canvas>
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-white/10 bg-[#09090B]/80 px-3 py-1.5 font-mono text-[11px] text-zinc-400 backdrop-blur">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Cache Hit (&lt;15ms)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Blocked / Drift
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            PII Redacted
          </span>
        </div>
      </div>
    </CanvasErrorBoundary>
  )
}
