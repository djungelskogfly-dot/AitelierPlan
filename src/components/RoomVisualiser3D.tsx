import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { FurnitureItem, Room, RoomOpening, WallSide } from '../types/space';
import { getFurniture3DTransform, mmToMetres } from '../utils/geometry';

export type CameraPreset =
  | 'isometric'
  | 'corner'
  | 'eye_level'
  | 'top_angle'
  | 'top_down';
export type LightingPreset =
  | 'daylight'
  | 'warm_afternoon'
  | 'morning_daylight'
  | 'golden_hour'
  | 'warm_evening';

export interface RoomVisualiser3DHandle {
  captureSnapshotPng: () => string | null;
}

interface RoomVisualiser3DProps {
  rooms: Room[];
  selectedFurnitureId: string | null;
  onSelectFurniture?: (id: string | null) => void;
  cutawayFrontWalls?: boolean;
  showFloorGrid?: boolean;
  cameraPreset?: CameraPreset;
  cameraResetNonce?: number;
  lightingPreset?: LightingPreset;
  compact?: boolean;
}

/** Detect software WebGL once via GPU renderer string to scale rendering cost cleanly */
const IS_SOFTWARE_GL = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
})();

/** Reusable pre-allocated vectors to avoid GC inside camera damping */
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

/** White-clay architectural studio materials (untextured, matte plaster palette) */
function useClayMaterials() {
  return useMemo(() => {
    const wall = new THREE.MeshStandardMaterial({
      color: '#F4F3EF',
      roughness: 0.92,
      metalness: 0.0,
    });
    const wallTopCap = new THREE.MeshStandardMaterial({
      color: '#E5E3DC',
      roughness: 0.94,
      metalness: 0.0,
    });
    const floor = new THREE.MeshStandardMaterial({
      color: '#ECEAE3',
      roughness: 0.9,
      metalness: 0.0,
    });
    const basePlinth = new THREE.MeshStandardMaterial({
      color: '#DDDAD2',
      roughness: 0.93,
      metalness: 0.0,
    });
    const trim = new THREE.MeshStandardMaterial({
      color: '#E3E0D8',
      roughness: 0.86,
      metalness: 0.0,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: '#DCE7F0',
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const furniturePrimary = new THREE.MeshStandardMaterial({
      color: '#FAF9F6',
      roughness: 0.88,
      metalness: 0.0,
    });
    const furnitureSecondary = new THREE.MeshStandardMaterial({
      color: '#EDEAE2',
      roughness: 0.92,
      metalness: 0.0,
    });
    const furnitureAccent = new THREE.MeshStandardMaterial({
      color: '#DFDCD3',
      roughness: 0.82,
      metalness: 0.0,
    });
    const furnitureSelected = new THREE.MeshStandardMaterial({
      color: '#E7EFF8',
      roughness: 0.82,
      metalness: 0.0,
      emissive: '#1E3A5F',
      emissiveIntensity: 0.09,
    });
    const furnitureSelectedAccent = new THREE.MeshStandardMaterial({
      color: '#D2DFEE',
      roughness: 0.86,
      metalness: 0.0,
      emissive: '#1E3A5F',
      emissiveIntensity: 0.12,
    });
    const rug = new THREE.MeshStandardMaterial({
      color: '#E7E4DC',
      roughness: 0.97,
      metalness: 0.0,
    });
    const rugSelected = new THREE.MeshStandardMaterial({
      color: '#DDE6F1',
      roughness: 0.95,
      metalness: 0.0,
    });

    return {
      wall,
      wallTopCap,
      floor,
      basePlinth,
      trim,
      glass,
      furniturePrimary,
      furnitureSecondary,
      furnitureAccent,
      furnitureSelected,
      furnitureSelectedAccent,
      rug,
      rugSelected,
    };
  }, []);
}

type ClayMaterials = ReturnType<typeof useClayMaterials>;

/** Procedural PMREM studio environment map for subtle ambient occlusion & clay shading */
const StudioEnvironment: React.FC = () => {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmremGenerator = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.45;
    }
    return () => {
      scene.environment = null;
      envRT.dispose();
      roomEnv.dispose();
      pmremGenerator.dispose();
    };
  }, [gl, scene]);

  return null;
};

/** Smoothly damped camera rig responding to preset changes without fighting manual OrbitControls */
const CameraController: React.FC<{
  room: Room;
  preset: CameraPreset;
  resetNonce: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}> = ({ room, preset, resetNonce, controlsRef }) => {
  const { camera, invalidate } = useThree();
  const isAnimatingRef = useRef(true);

  const w = mmToMetres(room.widthMm);
  const d = mmToMetres(room.depthMm);
  const h = mmToMetres(room.ceilingHeightMm);
  const maxSpan = Math.max(w, d, 3.2);

  useEffect(() => {
    isAnimatingRef.current = true;
    invalidate();
  }, [preset, resetNonce, w, d, h, invalidate]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const stopTransition = () => {
      isAnimatingRef.current = false;
    };
    controls.addEventListener('start', stopTransition);
    return () => {
      controls.removeEventListener('start', stopTransition);
    };
  }, [controlsRef]);

  useFrame((_, rawDelta) => {
    if (!isAnimatingRef.current) return;
    const controls = controlsRef.current;
    if (!controls) return;

    const dt = Math.min(rawDelta, 0.05);
    const cx = w / 2;
    const cz = d / 2;

    if (preset === 'isometric') {
      _targetPos.set(cx + maxSpan * 0.92, maxSpan * 0.88, cz + maxSpan * 0.98);
      _targetLook.set(cx, h * 0.25, cz);
    } else if (preset === 'corner') {
      _targetPos.set(
        cx + maxSpan * 0.62,
        Math.min(h * 0.94, 2.45),
        cz + maxSpan * 0.8,
      );
      _targetLook.set(cx - w * 0.14, h * 0.34, cz - d * 0.14);
    } else if (preset === 'eye_level') {
      const entryDoor = room.openings.find((op) => op.type === 'door');
      if (entryDoor) {
        const doorMidM = mmToMetres(
          entryDoor.offsetFromStartMm + entryDoor.widthMm / 2,
        );
        if (entryDoor.wallSide === 'west') {
          _targetPos.set(0.38, 1.55, Math.min(d - 0.35, Math.max(0.35, doorMidM)));
          _targetLook.set(w * 0.68, 1.05, d * 0.48);
        } else if (entryDoor.wallSide === 'south') {
          _targetPos.set(Math.min(w - 0.35, Math.max(0.35, doorMidM)), 1.55, d - 0.38);
          _targetLook.set(w * 0.48, 1.05, d * 0.3);
        } else if (entryDoor.wallSide === 'east') {
          _targetPos.set(w - 0.38, 1.55, Math.min(d - 0.35, Math.max(0.35, doorMidM)));
          _targetLook.set(w * 0.32, 1.05, d * 0.48);
        } else {
          _targetPos.set(Math.min(w - 0.35, Math.max(0.35, doorMidM)), 1.55, 0.38);
          _targetLook.set(w * 0.48, 1.05, d * 0.68);
        }
      } else {
        _targetPos.set(w * 0.84, 1.55, d * 0.86);
        _targetLook.set(w * 0.36, 1.0, d * 0.28);
      }
    } else if (preset === 'top_angle') {
      _targetPos.set(cx + maxSpan * 0.54, maxSpan * 1.14, cz + maxSpan * 0.68);
      _targetLook.set(cx, h * 0.16, cz);
    } else {
      // top_down
      _targetPos.set(cx, maxSpan * 1.68, cz + 0.02);
      _targetLook.set(cx, 0, cz);
    }

    if (IS_SOFTWARE_GL) {
      camera.position.copy(_targetPos);
      controls.target.copy(_targetLook);
      controls.update();
      isAnimatingRef.current = false;
      invalidate();
      return;
    }

    const alpha = 1 - Math.exp(-8 * dt);
    camera.position.lerp(_targetPos, alpha);
    controls.target.lerp(_targetLook, alpha);
    controls.update();

    if (
      camera.position.distanceToSquared(_targetPos) < 0.0004 &&
      controls.target.distanceToSquared(_targetLook) < 0.0004
    ) {
      camera.position.copy(_targetPos);
      controls.target.copy(_targetLook);
      controls.update();
      isAnimatingRef.current = false;
    } else {
      invalidate();
    }
  });

  return null;
};

/** Bridges Three.js renderer to imperative PNG snapshot capture */
const SnapshotBridge: React.FC<{
  captureRef: React.MutableRefObject<(() => string | null) | null>;
}> = ({ captureRef }) => {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    };
    return () => {
      captureRef.current = null;
    };
  }, [gl, scene, camera, captureRef]);

  return null;
};

interface WallOpeningMeshProps {
  opening: RoomOpening;
  wallThicknessM: number;
  wallHeightM: number;
  materials: ClayMaterials;
}

const WallOpeningDetail: React.FC<WallOpeningMeshProps> = ({
  opening,
  wallThicknessM,
  wallHeightM,
  materials,
}) => {
  const startM = mmToMetres(opening.offsetFromStartMm);
  const wM = mmToMetres(opening.widthMm);
  const hM = Math.min(mmToMetres(opening.heightMm), wallHeightM);
  const sillM = mmToMetres(opening.sillHeightMm);
  const frameT = 0.045;

  if (opening.type === 'window' && sillM < wallHeightM) {
    const visibleH = Math.min(hM, wallHeightM - sillM);
    return (
      <group position={[startM + wM / 2, sillM + visibleH / 2, 0]}>
        {/* Recessed glass pane */}
        <mesh material={materials.glass} renderOrder={2}>
          <boxGeometry args={[wM - frameT * 2, Math.max(0.05, visibleH - frameT * 2), 0.018]} />
        </mesh>
        {/* Bottom sill ledge */}
        <mesh
          position={[0, -visibleH / 2 + frameT / 2, 0.015]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[wM + 0.04, frameT, wallThicknessM + 0.04]} />
        </mesh>
        {/* Top frame */}
        <mesh
          position={[0, visibleH / 2 - frameT / 2, 0]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[wM, frameT, wallThicknessM * 0.72]} />
        </mesh>
        {/* Left & Right jambs */}
        <mesh
          position={[-wM / 2 + frameT / 2, 0, 0]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[frameT, visibleH, wallThicknessM * 0.72]} />
        </mesh>
        <mesh
          position={[wM / 2 - frameT / 2, 0, 0]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[frameT, visibleH, wallThicknessM * 0.72]} />
        </mesh>
        {/* Architectural centre mullion for large windows */}
        {wM >= 1.5 && (
          <mesh position={[0, 0, 0]} material={materials.trim} castShadow receiveShadow>
            <boxGeometry args={[0.04, visibleH - frameT * 2, wallThicknessM * 0.45]} />
          </mesh>
        )}
      </group>
    );
  }

  if (opening.type === 'door') {
    const visibleH = Math.min(hM, wallHeightM);
    const leafThickness = 0.044;
    const leafW = Math.max(0.4, wM - frameT * 2);
    const hingeRight = opening.swingDirection?.endsWith('right') ?? true;
    const swingInward = !opening.swingDirection?.startsWith('outward');
    const hingeX = hingeRight ? startM + wM - frameT : startM + frameT;
    const openAngle =
      (hingeRight ? 1 : -1) * (swingInward ? 1 : -1) * THREE.MathUtils.degToRad(38);

    return (
      <group>
        {/* Door jambs & header */}
        <mesh
          position={[startM + frameT / 2, visibleH / 2, 0]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[frameT, visibleH, wallThicknessM + 0.02]} />
        </mesh>
        <mesh
          position={[startM + wM - frameT / 2, visibleH / 2, 0]}
          material={materials.trim}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[frameT, visibleH, wallThicknessM + 0.02]} />
        </mesh>
        {wallHeightM >= hM && (
          <mesh
            position={[startM + wM / 2, hM - frameT / 2, 0]}
            material={materials.trim}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[wM, frameT, wallThicknessM + 0.02]} />
          </mesh>
        )}
        {/* Slightly ajar white-clay door leaf for unmistakable architectural readability */}
        <group
          position={[hingeX, 0, swingInward ? wallThicknessM / 2 - 0.02 : -wallThicknessM / 2 + 0.02]}
          rotation={[0, openAngle, 0]}
        >
          <mesh
            position={[hingeRight ? -leafW / 2 : leafW / 2, visibleH / 2, 0]}
            material={materials.furniturePrimary}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[leafW, visibleH - 0.015, leafThickness]} />
          </mesh>
        </group>
      </group>
    );
  }

  return null;
};

/** Renders a single architectural perimeter wall with real geometric cutouts for openings */
const ArchitecturalWall3D: React.FC<{
  side: WallSide;
  room: Room;
  cutaway: boolean;
  materials: ClayMaterials;
}> = ({ side, room, cutaway, materials }) => {
  const wM = mmToMetres(room.widthMm);
  const dM = mmToMetres(room.depthMm);
  const tM = mmToMetres(room.wallThicknessMm);
  const fullH = mmToMetres(room.ceilingHeightMm);
  const effectiveH = cutaway ? 0.36 : fullH;
  const wallLenM = side === 'north' || side === 'south' ? wM : dM;

  // Build local wall transform so local +X runs along opening offset direction, local +Z points inward into room,
  // and wall slab is centred at local z = 0 (interior face at z = +tM/2, exterior face at z = -tM/2).
  const wallTransform = useMemo(() => {
    switch (side) {
      case 'north':
        return {
          position: [0, 0, -tM / 2] as [number, number, number],
          rotationY: 0,
        };
      case 'south':
        return {
          position: [wM, 0, dM + tM / 2] as [number, number, number],
          rotationY: Math.PI,
        };
      case 'east':
        return {
          position: [wM + tM / 2, 0, 0] as [number, number, number],
          rotationY: -Math.PI / 2,
        };
      case 'west':
        // West wall offset runs from y=0 (North) to y=d (South).
        // If rotationY = +Math.PI/2, local +X -> -Z (North)! So to map local +X -> +Z (South) with +Z inward (+X):
        // Wait: rotationY = -Math.PI/2 maps local +X -> +Z and local +Z -> -X (outward).
        // For West wall we want interior face at x = 0 (outward is -X, inward is +X).
        // Let's map openings on West wall explicitly in local coordinates where local +X runs South -> North (from dM to 0):
        // rotationY = +Math.PI/2 maps local +X -> -Z (North) and local +Z -> +X (inward!).
        return {
          position: [-tM / 2, 0, dM] as [number, number, number],
          rotationY: Math.PI / 2,
        };
    }
  }, [side, wM, dM, tM]);

  const wallOpenings = useMemo(() => {
    const raw = room.openings.filter((o) => o.wallSide === side);
    // Map canonical offsetFromStartMm into this wall's local +X coordinate
    return raw
      .map((o) => {
        let localOffsetMm = o.offsetFromStartMm;
        if (side === 'south') {
          localOffsetMm = room.widthMm - o.offsetFromStartMm - o.widthMm;
        } else if (side === 'west') {
          localOffsetMm = room.depthMm - o.offsetFromStartMm - o.widthMm;
        }
        return { ...o, offsetFromStartMm: localOffsetMm };
      })
      .sort((a, b) => a.offsetFromStartMm - b.offsetFromStartMm);
  }, [room.openings, room.widthMm, room.depthMm, side]);

  // Slice solid wall boxes around openings
  const segments = useMemo(() => {
    const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
    let cursor = 0;

    for (const op of wallOpenings) {
      const opStart = Math.max(0, mmToMetres(op.offsetFromStartMm));
      const opWidth = mmToMetres(op.widthMm);
      const opEnd = Math.min(wallLenM, opStart + opWidth);
      const sillM = mmToMetres(op.sillHeightMm);
      const headM = mmToMetres(op.sillHeightMm + op.heightMm);

      if (opStart > cursor + 0.005) {
        boxes.push({
          x: (cursor + opStart) / 2,
          y: effectiveH / 2,
          w: opStart - cursor,
          h: effectiveH,
        });
      }

      // Apron below window sill
      const apronH = Math.min(sillM, effectiveH);
      if (apronH > 0.01) {
        boxes.push({
          x: (opStart + opEnd) / 2,
          y: apronH / 2,
          w: opEnd - opStart,
          h: apronH,
        });
      }

      // Lintel above opening head
      if (effectiveH > headM + 0.01) {
        const lintelH = effectiveH - headM;
        boxes.push({
          x: (opStart + opEnd) / 2,
          y: headM + lintelH / 2,
          w: opEnd - opStart,
          h: lintelH,
        });
      }

      cursor = Math.max(cursor, opEnd);
    }

    if (wallLenM > cursor + 0.005) {
      boxes.push({
        x: (cursor + wallLenM) / 2,
        y: effectiveH / 2,
        w: wallLenM - cursor,
        h: effectiveH,
      });
    }

    return boxes;
  }, [wallOpenings, wallLenM, effectiveH]);

  // Corner filler pillars at both ends so exterior corners close cleanly
  const cornerExtras =
    side === 'north' || side === 'south'
      ? [
          { x: -tM / 2, y: effectiveH / 2, w: tM, h: effectiveH },
          { x: wallLenM + tM / 2, y: effectiveH / 2, w: tM, h: effectiveH },
        ]
      : [];

  return (
    <group position={wallTransform.position} rotation={[0, wallTransform.rotationY, 0]}>
      {[...segments, ...cornerExtras].map((seg, idx) => (
        <mesh
          key={`${side}-seg-${idx}`}
          position={[seg.x, seg.y, 0]}
          material={materials.wall}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[seg.w, seg.h, tM]} />
        </mesh>
      ))}

      {/* Subtle architectural cap strip on cutaway walls */}
      {cutaway && (
        <mesh
          position={[wallLenM / 2, effectiveH + 0.004, 0]}
          material={materials.wallTopCap}
          receiveShadow
        >
          <boxGeometry
            args={[
              side === 'north' || side === 'south' ? wallLenM + tM * 2 : wallLenM,
              0.008,
              tM + 0.004,
            ]}
          />
        </mesh>
      )}

      {wallOpenings.map((op) => (
        <WallOpeningDetail
          key={op.id}
          opening={op}
          wallThicknessM={tM}
          wallHeightM={effectiveH}
          materials={materials}
        />
      ))}
    </group>
  );
};

/** Composite multi-part white-clay procedural furniture piece grounded at y = 0 */
const ClayFurniturePiece: React.FC<{
  item: FurnitureItem;
  isSelected: boolean;
  materials: ClayMaterials;
  onSelect?: (id: string) => void;
}> = ({ item, isSelected, materials, onSelect }) => {
  const { position, rotationY, widthM: w, depthM: d, heightM: h } =
    getFurniture3DTransform(item);

  const primaryMat = isSelected ? materials.furnitureSelected : materials.furniturePrimary;
  const secondaryMat = isSelected
    ? materials.furnitureSelectedAccent
    : materials.furnitureSecondary;
  const accentMat = isSelected ? materials.furnitureSelectedAccent : materials.furnitureAccent;

  const renderCompositeBody = () => {
    switch (item.category) {
      case 'rug':
        return (
          <group>
            <mesh
              position={[0, Math.max(0.008, h / 2), 0]}
              material={isSelected ? materials.rugSelected : materials.rug}
              receiveShadow
            >
              <boxGeometry args={[w, Math.max(0.012, h), d]} />
            </mesh>
            <mesh
              position={[0, Math.max(0.014, h + 0.002), 0]}
              material={secondaryMat}
              receiveShadow
            >
              <boxGeometry args={[Math.max(0.1, w - 0.16), 0.003, Math.max(0.1, d - 0.16)]} />
            </mesh>
          </group>
        );

      case 'sofa': {
        const legH = 0.12;
        const baseH = 0.16;
        const seatH = 0.16;
        const armW = Math.min(0.18, w * 0.1);
        const backD = Math.min(0.24, d * 0.27);
        const armH = Math.min(0.62, h * 0.76);
        const innerW = Math.max(0.4, w - armW * 2);
        const cushionW = innerW / 3 - 0.016;
        const cushionD = d - backD - 0.02;

        return (
          <group>
            {/* 4 architectural legs */}
            {[
              [-w / 2 + 0.09, -d / 2 + 0.09],
              [w / 2 - 0.09, -d / 2 + 0.09],
              [-w / 2 + 0.09, d / 2 - 0.09],
              [w / 2 - 0.09, d / 2 - 0.09],
            ].map(([lx, lz], i) => (
              <mesh
                key={i}
                position={[lx, legH / 2, lz]}
                material={accentMat}
                castShadow
                receiveShadow
              >
                <cylinderGeometry args={[0.024, 0.018, legH, 10]} />
              </mesh>
            ))}
            {/* Base deck */}
            <mesh
              position={[0, legH + baseH / 2, 0]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.02, baseH, d - 0.02]} />
            </mesh>
            {/* Backrest shell along local -Z */}
            <mesh
              position={[0, legH + (h - legH) / 2, -d / 2 + backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, h - legH, backD]} />
            </mesh>
            {/* Left & Right armrests */}
            <mesh
              position={[-w / 2 + armW / 2, legH + (armH - legH) / 2, backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[armW, armH - legH, d - backD]} />
            </mesh>
            <mesh
              position={[w / 2 - armW / 2, legH + (armH - legH) / 2, backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[armW, armH - legH, d - backD]} />
            </mesh>
            {/* 3 individual seat cushions + 3 back cushions */}
            {[-1, 0, 1].map((idx) => (
              <React.Fragment key={idx}>
                <mesh
                  position={[
                    idx * (cushionW + 0.016),
                    legH + baseH + seatH / 2,
                    backD / 2 + 0.01,
                  ]}
                  material={primaryMat}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[cushionW, seatH, cushionD]} />
                </mesh>
                <mesh
                  position={[
                    idx * (cushionW + 0.016),
                    legH + baseH + seatH + (h - legH - baseH - seatH) * 0.48,
                    -d / 2 + backD + 0.075,
                  ]}
                  rotation={[-0.1, 0, 0]}
                  material={secondaryMat}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry
                    args={[cushionW - 0.02, Math.max(0.22, h - legH - baseH - seatH), 0.14]}
                  />
                </mesh>
              </React.Fragment>
            ))}
          </group>
        );
      }

      case 'armchair': {
        const legH = 0.14;
        const seatH = 0.24;
        const armW = Math.min(0.14, w * 0.17);
        const backD = Math.min(0.2, d * 0.24);
        const armH = Math.min(0.58, h * 0.74);

        return (
          <group>
            {[
              [-w / 2 + 0.08, -d / 2 + 0.08],
              [w / 2 - 0.08, -d / 2 + 0.08],
              [-w / 2 + 0.08, d / 2 - 0.08],
              [w / 2 - 0.08, d / 2 - 0.08],
            ].map(([lx, lz], i) => (
              <mesh
                key={i}
                position={[lx, legH / 2, lz]}
                material={accentMat}
                castShadow
                receiveShadow
              >
                <cylinderGeometry args={[0.022, 0.016, legH, 10]} />
              </mesh>
            ))}
            <mesh
              position={[0, legH + seatH / 2, 0.03]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - armW * 1.4, seatH, d - 0.06]} />
            </mesh>
            <mesh
              position={[0, legH + (h - legH) / 2, -d / 2 + backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, h - legH, backD]} />
            </mesh>
            <mesh
              position={[-w / 2 + armW / 2, legH + (armH - legH) / 2, backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[armW, armH - legH, d - backD]} />
            </mesh>
            <mesh
              position={[w / 2 - armW / 2, legH + (armH - legH) / 2, backD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[armW, armH - legH, d - backD]} />
            </mesh>
            <mesh
              position={[0, legH + seatH + 0.06, 0.05]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - armW * 2 - 0.02, 0.12, d - backD - 0.06]} />
            </mesh>
          </group>
        );
      }

      case 'coffee_table':
      case 'dining_table': {
        const topThick = 0.042;
        const legH = h - topThick;
        const legInsetX = Math.min(0.11, w * 0.12);
        const legInsetZ = Math.min(0.1, d * 0.14);
        const legRadius = item.category === 'dining_table' ? 0.028 : 0.022;

        return (
          <group>
            {/* Tabletop */}
            <mesh
              position={[0, h - topThick / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, topThick, d]} />
            </mesh>
            {/* Under-apron or lower shelf */}
            {item.category === 'coffee_table' ? (
              <mesh
                position={[0, legH * 0.34, 0]}
                material={secondaryMat}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[w - legInsetX * 1.8, 0.024, d - legInsetZ * 1.8]} />
              </mesh>
            ) : (
              <mesh
                position={[0, h - topThick - 0.04, 0]}
                material={secondaryMat}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[w - legInsetX * 2, 0.06, d - legInsetZ * 2]} />
              </mesh>
            )}
            {/* 4 Legs */}
            {[
              [-w / 2 + legInsetX, -d / 2 + legInsetZ],
              [w / 2 - legInsetX, -d / 2 + legInsetZ],
              [-w / 2 + legInsetX, d / 2 - legInsetZ],
              [w / 2 - legInsetX, d / 2 - legInsetZ],
            ].map(([lx, lz], i) => (
              <mesh
                key={i}
                position={[lx, legH / 2, lz]}
                material={accentMat}
                castShadow
                receiveShadow
              >
                <cylinderGeometry args={[legRadius, legRadius * 0.85, legH, 12]} />
              </mesh>
            ))}
          </group>
        );
      }

      case 'media_console': {
        const plinthH = 0.1;
        const topH = 0.032;
        const bodyH = Math.max(0.2, h - plinthH - topH);
        const doorW = (w - 0.08) / 3;
        return (
          <group>
            {/* Recessed plinth */}
            <mesh
              position={[0, plinthH / 2, 0]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.14, plinthH, d - 0.08]} />
            </mesh>
            {/* Main cabinet carcass */}
            <mesh
              position={[0, plinthH + bodyH / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, bodyH, d]} />
            </mesh>
            {/* Crisp top slab */}
            <mesh
              position={[0, h - topH / 2, 0]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w + 0.015, topH, d + 0.015]} />
            </mesh>
            {/* Three articulated cabinet fronts along +Z */}
            {[-1, 0, 1].map((idx) => (
              <mesh
                key={idx}
                position={[idx * (doorW + 0.015), plinthH + bodyH / 2, d / 2 + 0.008]}
                material={secondaryMat}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[doorW - 0.012, bodyH - 0.04, 0.016]} />
              </mesh>
            ))}
          </group>
        );
      }

      case 'bookshelf': {
        const sideT = 0.032;
        const shelfCount = 5;
        const innerW = Math.max(0.2, w - sideT * 2);
        return (
          <group>
            {/* Back panel */}
            <mesh
              position={[0, h / 2, -d / 2 + 0.012]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, h, 0.022]} />
            </mesh>
            {/* Left & Right uprights */}
            <mesh
              position={[-w / 2 + sideT / 2, h / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[sideT, h, d]} />
            </mesh>
            <mesh
              position={[w / 2 - sideT / 2, h / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[sideT, h, d]} />
            </mesh>
            {/* Shelves */}
            {Array.from({ length: shelfCount + 1 }).map((_, idx) => {
              const sy =
                idx === 0
                  ? 0.05
                  : idx === shelfCount
                    ? h - 0.016
                    : 0.05 + ((h - 0.07) / shelfCount) * idx;
              return (
                <mesh
                  key={idx}
                  position={[0, sy, 0]}
                  material={primaryMat}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[innerW, 0.028, d - 0.01]} />
                </mesh>
              );
            })}
            {/* Minimalist architectural clay book blocks on middle shelves */}
            <mesh
              position={[-innerW * 0.24, 0.05 + (h - 0.07) * 0.4 + 0.13, 0.01]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[innerW * 0.32, 0.23, d * 0.62]} />
            </mesh>
            <mesh
              position={[innerW * 0.2, 0.05 + (h - 0.07) * 0.6 + 0.12, 0.01]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[innerW * 0.28, 0.21, d * 0.58]} />
            </mesh>
          </group>
        );
      }

      case 'side_table': {
        const r = Math.min(w, d) / 2;
        return (
          <group>
            <mesh position={[0, 0.02, 0]} material={accentMat} castShadow receiveShadow>
              <cylinderGeometry args={[r * 0.62, r * 0.68, 0.04, 24]} />
            </mesh>
            <mesh position={[0, h / 2, 0]} material={secondaryMat} castShadow receiveShadow>
              <cylinderGeometry args={[0.028, 0.036, h - 0.06, 16]} />
            </mesh>
            <mesh position={[0, h - 0.018, 0]} material={primaryMat} castShadow receiveShadow>
              <cylinderGeometry args={[r, r * 0.96, 0.036, 28]} />
            </mesh>
          </group>
        );
      }

      case 'lamp': {
        const r = Math.min(w, d) / 2;
        const shadeH = Math.min(0.32, h * 0.22);
        return (
          <group>
            <mesh position={[0, 0.02, 0]} material={accentMat} castShadow receiveShadow>
              <cylinderGeometry args={[r * 0.72, r * 0.78, 0.04, 20]} />
            </mesh>
            <mesh
              position={[0, (h - shadeH * 0.5) / 2, 0]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[0.016, 0.02, h - shadeH * 0.5, 12]} />
            </mesh>
            <mesh
              position={[0, h - shadeH / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[r * 0.78, r, shadeH, 24]} />
            </mesh>
          </group>
        );
      }

      case 'plant': {
        const r = Math.min(w, d) / 2;
        const potH = Math.min(0.42, h * 0.36);
        return (
          <group>
            {/* Ceramic clay planter */}
            <mesh position={[0, potH / 2, 0]} material={secondaryMat} castShadow receiveShadow>
              <cylinderGeometry args={[r * 0.76, r * 0.62, potH, 20]} />
            </mesh>
            {/* Central sculptural stem */}
            <mesh
              position={[0, potH + (h - potH) * 0.35, 0]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[0.02, 0.03, (h - potH) * 0.7, 10]} />
            </mesh>
            {/* Sculptural architectural clay foliage forms */}
            {[
              [0, potH + (h - potH) * 0.72, 0, r * 0.68],
              [r * 0.38, potH + (h - potH) * 0.52, r * 0.2, r * 0.52],
              [-r * 0.36, potH + (h - potH) * 0.56, -r * 0.18, r * 0.54],
              [r * 0.15, potH + (h - potH) * 0.42, -r * 0.36, r * 0.46],
            ].map(([fx, fy, fz, fr], i) => (
              <mesh
                key={i}
                position={[fx, fy, fz]}
                material={primaryMat}
                castShadow
                receiveShadow
              >
                <dodecahedronGeometry args={[fr, 1]} />
              </mesh>
            ))}
          </group>
        );
      }

      case 'bed': {
        const baseH = 0.24;
        const mattressH = 0.22;
        const headD = 0.1;
        const pillowW = Math.max(0.32, (w - 0.22) / 2);
        return (
          <group>
            {/* Bed base plinth */}
            <mesh position={[0, baseH / 2, 0]} material={accentMat} castShadow receiveShadow>
              <boxGeometry args={[w - 0.04, baseH, d - 0.04]} />
            </mesh>
            {/* Headboard along local -Z */}
            <mesh
              position={[0, h / 2, -d / 2 + headD / 2]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, h, headD]} />
            </mesh>
            {/* Mattress */}
            <mesh
              position={[0, baseH + mattressH / 2, headD / 2]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.06, mattressH, d - headD - 0.04]} />
            </mesh>
            {/* Two pillows */}
            <mesh
              position={[-w / 4, baseH + mattressH + 0.06, -d / 2 + headD + 0.26]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[pillowW, 0.12, 0.38]} />
            </mesh>
            <mesh
              position={[w / 4, baseH + mattressH + 0.06, -d / 2 + headD + 0.26]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[pillowW, 0.12, 0.38]} />
            </mesh>
          </group>
        );
      }

      case 'wardrobe': {
        const plinthH = 0.09;
        const bodyH = Math.max(0.4, h - plinthH);
        const doorW = (w - 0.04) / 2;
        return (
          <group>
            <mesh position={[0, plinthH / 2, 0]} material={accentMat} castShadow receiveShadow>
              <boxGeometry args={[w - 0.06, plinthH, d - 0.06]} />
            </mesh>
            <mesh
              position={[0, plinthH + bodyH / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, bodyH, d]} />
            </mesh>
            {/* Double articulated door panels along +Z */}
            {[-1, 1].map((side) => (
              <mesh
                key={side}
                position={[side * (doorW / 2 + 0.006), plinthH + bodyH / 2, d / 2 + 0.008]}
                material={secondaryMat}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[doorW - 0.014, bodyH - 0.04, 0.016]} />
              </mesh>
            ))}
          </group>
        );
      }

      case 'nightstand': {
        const legH = 0.12;
        const bodyH = Math.max(0.2, h - legH);
        return (
          <group>
            <mesh position={[0, legH / 2, 0]} material={accentMat} castShadow receiveShadow>
              <boxGeometry args={[w - 0.08, legH, d - 0.08]} />
            </mesh>
            <mesh
              position={[0, legH + bodyH / 2, 0]}
              material={primaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, bodyH, d]} />
            </mesh>
            <mesh
              position={[0, legH + bodyH * 0.72, d / 2 + 0.008]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.05, bodyH * 0.4, 0.016]} />
            </mesh>
            <mesh
              position={[0, legH + bodyH * 0.28, d / 2 + 0.008]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.05, bodyH * 0.4, 0.016]} />
            </mesh>
          </group>
        );
      }

      case 'desk': {
        const topH = 0.036;
        const legH = Math.max(0.4, h - topH);
        const legW = 0.045;
        return (
          <group>
            <mesh position={[0, h - topH / 2, 0]} material={primaryMat} castShadow receiveShadow>
              <boxGeometry args={[w, topH, d]} />
            </mesh>
            {/* Architectural side trestle panels */}
            <mesh
              position={[-w / 2 + 0.06, legH / 2, 0]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[legW, legH, d - 0.08]} />
            </mesh>
            <mesh
              position={[w / 2 - 0.06, legH / 2, 0]}
              material={accentMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[legW, legH, d - 0.08]} />
            </mesh>
            {/* Modesty / stretcher beam */}
            <mesh
              position={[0, legH * 0.78, -d / 2 + 0.08]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.14, 0.14, 0.025]} />
            </mesh>
          </group>
        );
      }

      case 'office_chair':
      case 'dining_chair': {
        const seatY = 0.45;
        const seatH = 0.06;
        const backH = Math.max(0.32, h - seatY);
        return (
          <group>
            {item.category === 'office_chair' ? (
              <>
                <mesh position={[0, 0.04, 0]} material={accentMat} castShadow receiveShadow>
                  <cylinderGeometry args={[Math.min(w, d) * 0.42, Math.min(w, d) * 0.45, 0.05, 16]} />
                </mesh>
                <mesh position={[0, seatY / 2, 0]} material={accentMat} castShadow receiveShadow>
                  <cylinderGeometry args={[0.028, 0.032, seatY, 12]} />
                </mesh>
              </>
            ) : (
              [
                [-w / 2 + 0.05, -d / 2 + 0.05],
                [w / 2 - 0.05, -d / 2 + 0.05],
                [-w / 2 + 0.05, d / 2 - 0.05],
                [w / 2 - 0.05, d / 2 - 0.05],
              ].map(([lx, lz], i) => (
                <mesh
                  key={i}
                  position={[lx, seatY / 2, lz]}
                  material={accentMat}
                  castShadow
                  receiveShadow
                >
                  <cylinderGeometry args={[0.018, 0.015, seatY, 10]} />
                </mesh>
              ))
            )}
            <mesh position={[0, seatY, 0]} material={primaryMat} castShadow receiveShadow>
              <boxGeometry args={[w - 0.04, seatH, d - 0.04]} />
            </mesh>
            <mesh
              position={[0, seatY + backH / 2, -d / 2 + 0.04]}
              material={secondaryMat}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w - 0.06, backH, 0.055]} />
            </mesh>
          </group>
        );
      }
    }
  };

  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      onClick={(e) => {
        if (!onSelect) return;
        e.stopPropagation();
        onSelect(item.id);
      }}
    >
      {renderCompositeBody()}
    </group>
  );
};

const ClayRoomScene: React.FC<{
  room: Room;
  selectedFurnitureId: string | null;
  onSelectFurniture?: (id: string | null) => void;
  cutawayFrontWalls: boolean;
  showFloorGrid: boolean;
  cameraPreset: CameraPreset;
  cameraResetNonce: number;
  lightingPreset: LightingPreset;
  captureRef: React.MutableRefObject<(() => string | null) | null>;
}> = ({
  room,
  selectedFurnitureId,
  onSelectFurniture,
  cutawayFrontWalls,
  showFloorGrid,
  cameraPreset,
  cameraResetNonce,
  lightingPreset,
  captureRef,
}) => {
  const materials = useClayMaterials();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { invalidate } = useThree();

  const wM = mmToMetres(room.widthMm);
  const dM = mmToMetres(room.depthMm);
  const tM = mmToMetres(room.wallThicknessMm);
  const hM = mmToMetres(room.ceilingHeightMm);

  useEffect(() => {
    invalidate();
  }, [
    room,
    selectedFurnitureId,
    cutawayFrontWalls,
    showFloorGrid,
    lightingPreset,
    invalidate,
  ]);

  const lightingConfig = useMemo(() => {
    if (lightingPreset === 'golden_hour' || lightingPreset === 'warm_afternoon') {
      return {
        bg: '#F4F1EC',
        hemiSky: '#FFF0DC',
        hemiGround: '#C8B8A6',
        hemiIntensity: 0.78,
        keyColor: '#FFD8A6',
        keyIntensity: 1.72,
        keyPos: [wM + 5.2, 4.1, -3.5] as [number, number, number],
        fillColor: '#FFE5C4',
        fillIntensity: 0.38,
        interiorGlow: 0,
      };
    }
    if (lightingPreset === 'warm_evening') {
      return {
        bg: '#E8ECF2',
        hemiSky: '#B8C9DF',
        hemiGround: '#756A5E',
        hemiIntensity: 0.56,
        keyColor: '#FFD099',
        keyIntensity: 0.92,
        keyPos: [wM * 0.55, 5.2, dM * 0.35] as [number, number, number],
        fillColor: '#A9C0DE',
        fillIntensity: 0.34,
        interiorGlow: 3.4,
      };
    }
    // morning_daylight | daylight
    return {
      bg: '#F3F5F8',
      hemiSky: '#ECF4FF',
      hemiGround: '#D6D4CC',
      hemiIntensity: 0.88,
      keyColor: '#F8FBFF',
      keyIntensity: 1.42,
      keyPos: [wM + 3.2, 7.6, dM + 2.6] as [number, number, number],
      fillColor: '#DCE8F7',
      fillIntensity: 0.45,
      interiorGlow: 0,
    };
  }, [lightingPreset, wM, dM]);

  const shadowExtent = Math.max(wM, dM) + 2.5;

  return (
    <>
      <color attach="background" args={[lightingConfig.bg]} />
      <fog attach="fog" args={[lightingConfig.bg, 14, 34]} />

      <StudioEnvironment />

      {/* Balanced architectural lighting rig synced to Lighting Mood */}
      <hemisphereLight
        args={[
          lightingConfig.hemiSky,
          lightingConfig.hemiGround,
          lightingConfig.hemiIntensity,
        ]}
      />
      <directionalLight
        position={lightingConfig.keyPos}
        color={lightingConfig.keyColor}
        intensity={lightingConfig.keyIntensity}
        castShadow={!IS_SOFTWARE_GL}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-camera-near={0.5}
        shadow-camera-far={24}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
      />
      <directionalLight
        position={[-4.5, 4.2, -3.5]}
        color={lightingConfig.fillColor}
        intensity={lightingConfig.fillIntensity}
      />
      {lightingConfig.interiorGlow > 0 && (
        <pointLight
          position={[wM / 2, Math.max(1.9, hM - 0.35), dM / 2]}
          color="#FFD8A6"
          intensity={lightingConfig.interiorGlow}
          distance={Math.max(wM, dM) * 2.4}
          decay={1.8}
        />
      )}

      {/* Exterior architectural plinth ground plane */}
      <mesh
        position={[wM / 2, -0.085, dM / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={() => onSelectFurniture?.(null)}
      >
        <planeGeometry args={[48, 48]} />
        <meshStandardMaterial color="#EFF1F4" roughness={0.96} metalness={0} />
      </mesh>

      {/* Architectural model plinth base */}
      <mesh
        position={[wM / 2, -0.04, dM / 2]}
        material={materials.basePlinth}
        receiveShadow
        castShadow
      >
        <boxGeometry args={[wM + tM * 2 + 0.12, 0.08, dM + tM * 2 + 0.12]} />
      </mesh>

      {/* Interior room floor slab: top face strictly flush at y = 0, from (0,0) to (wM, dM) */}
      <mesh
        position={[wM / 2, -0.02, dM / 2]}
        material={materials.floor}
        receiveShadow
        onClick={() => onSelectFurniture?.(null)}
      >
        <boxGeometry args={[wM, 0.04, dM]} />
      </mesh>

      {/* Optional 1-metre architectural floor reference grid */}
      {showFloorGrid && (
        <gridHelper
          args={[Math.ceil(Math.max(wM, dM)) + 4, Math.ceil(Math.max(wM, dM)) + 4, '#CBD5E1', '#E2E8F0']}
          position={[wM / 2, -0.082, dM / 2]}
        />
      )}

      {/* Four perimeter walls mapped directly from rooms[0] */}
      <ArchitecturalWall3D
        side="north"
        room={room}
        cutaway={false}
        materials={materials}
      />
      <ArchitecturalWall3D
        side="west"
        room={room}
        cutaway={false}
        materials={materials}
      />
      <ArchitecturalWall3D
        side="south"
        room={room}
        cutaway={cutawayFrontWalls}
        materials={materials}
      />
      <ArchitecturalWall3D
        side="east"
        room={room}
        cutaway={cutawayFrontWalls}
        materials={materials}
      />

      {/* White-clay furniture items mapped identically from rooms[0].furniture */}
      {room.furniture.map((item) => (
        <ClayFurniturePiece
          key={item.id}
          item={item}
          isSelected={selectedFurnitureId === item.id}
          materials={materials}
          onSelect={onSelectFurniture}
        />
      ))}

      {/* Subtle origin datum marker at (0, 0, 0) */}
      <mesh position={[0.04, 0.006, 0.04]}>
        <cylinderGeometry args={[0.028, 0.028, 0.008, 16]} />
        <meshStandardMaterial color="#1E3A5F" roughness={0.6} />
      </mesh>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={[wM / 2, hM * 0.25, dM / 2]}
        enableDamping={!IS_SOFTWARE_GL}
        dampingFactor={0.08}
        minDistance={0.65}
        maxDistance={16}
        maxPolarAngle={Math.PI / 2 - 0.03}
        onChange={() => invalidate()}
      />

      <CameraController
        room={room}
        preset={cameraPreset}
        resetNonce={cameraResetNonce}
        controlsRef={controlsRef}
      />

      <SnapshotBridge captureRef={captureRef} />
    </>
  );
};

export const RoomVisualiser3D = forwardRef<
  RoomVisualiser3DHandle,
  RoomVisualiser3DProps
>(
  (
    {
      rooms,
      selectedFurnitureId,
      onSelectFurniture,
      cutawayFrontWalls = true,
      showFloorGrid = true,
      cameraPreset = 'isometric',
      cameraResetNonce = 0,
      lightingPreset = 'morning_daylight',
      compact = false,
    },
    ref,
  ) => {
    const [contextLost, setContextLost] = useState(false);
    const captureRef = useRef<(() => string | null) | null>(null);
    const activeRoom = rooms[0];

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshotPng: () => captureRef.current?.() ?? null,
      }),
      [],
    );

    if (!activeRoom) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#F3F4F6] text-sm text-[#64748B]">
          No room loaded for 3D modelling.
        </div>
      );
    }

    if (contextLost) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#F3F4F6] p-6 text-center">
          <p className="text-sm font-medium text-[#111827]">
            WebGL 3D context temporarily suspended
          </p>
          <p className="text-xs text-[#64748B]">
            Reload the visualiser to restore the interactive white-clay model.
          </p>
          <button
            type="button"
            onClick={() => setContextLost(false)}
            className="mt-2 rounded-md bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#162C49]"
          >
            Restore 3D Visualiser
          </button>
        </div>
      );
    }

    return (
      <div className="relative h-full w-full bg-[#F3F4F6]">
        <Canvas
          frameloop="demand"
          shadows={!IS_SOFTWARE_GL}
          dpr={IS_SOFTWARE_GL ? 1 : [1, 2]}
          camera={{
            fov: compact ? 42 : 38,
            near: 0.1,
            far: 60,
            position: [6.5, 5.2, 6.8],
          }}
          gl={{
            antialias: !IS_SOFTWARE_GL,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            const dom = gl.domElement;
            const handleLost = (e: Event) => {
              e.preventDefault();
              setContextLost(true);
            };
            const handleRestored = () => setContextLost(false);
            dom.addEventListener('webglcontextlost', handleLost);
            dom.addEventListener('webglcontextrestored', handleRestored);
          }}
        >
          <ClayRoomScene
            room={activeRoom}
            selectedFurnitureId={selectedFurnitureId}
            onSelectFurniture={onSelectFurniture}
            cutawayFrontWalls={cutawayFrontWalls}
            showFloorGrid={showFloorGrid}
            cameraPreset={cameraPreset}
            cameraResetNonce={cameraResetNonce}
            lightingPreset={lightingPreset}
            captureRef={captureRef}
          />
        </Canvas>
      </div>
    );
  },
);

RoomVisualiser3D.displayName = 'RoomVisualiser3D';
