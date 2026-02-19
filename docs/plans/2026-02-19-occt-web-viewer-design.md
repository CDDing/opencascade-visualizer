# OCCT Web Shape Viewer Design

## Goal

STEP/BREP 파일을 브라우저에서 로드하여 3D 시각화 + TopoDS_Shape 토폴로지 트리를 탐색하는 웹 애플리케이션.

## Constraints

- OCCT WASM ~25-30MB (gzip). CDN + Service Worker 캐싱으로 대응.
- 서버 없이 정적 호스팅만으로 동작해야 함.

## Tech Stack

| Layer | Choice | Reason |
|-------|--------|--------|
| CAD Kernel | opencascade.js (WASM) | OCCT 7.7, TopoDS API 직접 접근 |
| 3D Rendering | Three.js | 경량, 널리 사용됨 |
| Build Tool | Vite | 빠른 HMR, WASM 지원 |
| Language | TypeScript (Vanilla) | 프레임워크 오버헤드 없이 경량 |

## Architecture

```
Browser
├── Drop Zone (.step/.brep)
│   ↓
├── opencascade.js (WASM)
│   ├── STEPControl_Reader / BRepTools
│   ├── TopoDS_Iterator (트리 구조 순회)
│   └── BRepMesh_IncrementalMesh (메시화)
│   ↓
├── Three.js 3D Viewport
│   ├── Face meshes (THREE.Mesh per Face)
│   ├── Edge lines (THREE.LineSegments)
│   └── Vertex points (THREE.Points)
│   ↓
├── Topology Tree Panel (좌측)
│   └── Compound → Solid → Shell → Face → Wire → Edge → Vertex
│   ↓
└── Properties Panel (우측)
    └── Shape 타입별 속성 표시
```

## Data Flow

### 1. File Load

1. 사용자가 .step/.brep 파일을 드롭/선택
2. `STEPControl_Reader` 또는 `BRepTools::Read`로 파싱
3. `reader.OneShape()`로 TopoDS_Shape 획득

### 2. Topology Tree Extraction

**`TopoDS_Iterator`로 직속 자식 순회** (TopExp_Explorer는 플랫 순회이므로 트리 구조에 부적합):

```
function buildTree(shape):
  node = { type: shape.ShapeType(), children: [] }
  iterator = new TopoDS_Iterator(shape)
  while iterator.More():
    child = iterator.Value()
    node.children.push(buildTree(child))  // 재귀
    iterator.Next()
  return node
```

루트 Shape의 타입에 따라 유연하게 처리:
- Compound → 자식 순회
- 단독 Solid/Face → 해당 Shape이 루트

Shape 고유 식별: `TopTools_IndexedMapOfShape`으로 중복 제거 + 고유 ID 부여.

```typescript
interface TopoNode {
  type: 'Compound' | 'Solid' | 'Shell' | 'Face' | 'Wire' | 'Edge' | 'Vertex'
  id: number          // IndexedMap 기반 고유 ID
  shapeRef: number    // WASM 참조 인덱스 (ShapeRegistry 관리)
  children: TopoNode[]
  properties: Record<string, string | number>
}
```

### 3. Mesh Generation

- 전체 Shape에 `BRepMesh_IncrementalMesh(shape, deflection)` 한 번 실행
  - deflection: BoundingBox 대각선 * 0.001 (적응형)
- Face별로 `BRep_Tool::Triangulation(face)`에서 삼각 메시 추출 → `THREE.Mesh`
- Edge별로 `BRep_Tool::Polygon3D(edge)` 또는 `BRepAdaptor_Curve` → `THREE.LineSegments`
- Vertex별로 `BRep_Tool::Pnt(vertex)` → `THREE.Points`

**하이라이트 방식**: 선택 시 해당 mesh의 material emissive 색상 변경 + EdgesGeometry로 외곽선 추가.

### 4. Interaction: Click ↔ Tree Sync

**3D 뷰포트 클릭:**
- Raycaster → Face mesh 히트 → 트리에서 해당 Face 노드 선택

**트리 노드 클릭:**

| 클릭 대상 | 3D 하이라이트 |
|-----------|-------------|
| Compound | 전체 메시 |
| Solid | 해당 Solid의 모든 Face |
| Shell | 해당 Shell의 모든 Face |
| Face | 해당 Face 메시 |
| Wire | 해당 Wire의 Edge 라인들 |
| Edge | 해당 Edge 라인 |
| Vertex | 해당 점 |

## UI Layout

```
┌─────────────────────────────────────────────────────┐
│  OCCT Shape Viewer              [Upload .step/.brep]│
├────────────┬────────────────────────┬───────────────┤
│ Topo Tree  │    3D Viewport         │  Properties   │
│ (250px)    │    (flex-1)            │  (250px)      │
│            │                        │               │
│ ▼ Compound │                        │ Type: Face    │
│   ▼ Solid  │    ┌────────┐          │ Surface: Plane│
│     ▼ Shell│    │ Model  │          │ Orientation:  │
│       Face1│    └────────┘          │   FORWARD     │
│       Face2│                        │ Area: 100.0   │
│     ▼ Wire │                        │ Edges: 4      │
│       Edge1│                        │               │
├────────────┴────────────────────────┴───────────────┤
│  Status: Loaded box.step (3 Solids, 18 Faces)      │
└─────────────────────────────────────────────────────┘
```

## Properties by Shape Type

| Shape Type | Properties |
|------------|-----------|
| Compound | 하위 Shape 개수 |
| Solid | Face/Edge/Vertex 수, Volume |
| Shell | Face 수, Closed 여부 |
| Face | Surface type, Area, Orientation |
| Wire | Edge 수, Closed 여부 |
| Edge | Curve type, Length |
| Vertex | Coordinates (X, Y, Z) |

## WASM Memory Management

opencascade.js의 모든 C++ 객체는 명시적으로 `.delete()` 해야 함.

**ShapeRegistry 패턴:**

```typescript
class ShapeRegistry {
  private objects: Set<{ delete(): void }> = new Set()

  track<T extends { delete(): void }>(obj: T): T {
    this.objects.add(obj)
    return obj
  }

  disposeAll(): void {
    for (const obj of this.objects) obj.delete()
    this.objects.clear()
  }
}
```

- 새 파일 로드 시 `registry.disposeAll()` 후 새 Shape 로드.
- `TopoNode.shapeRef`는 인덱스만 저장, 실제 WASM 객체는 Registry가 관리.

## Error Handling

- `STEPControl_Reader.ReadFile()` 반환값 체크 (`IFSelect_RetDone` 확인)
- `TransferRoots()` 후 Shape 유효성 검증
- 모든 WASM 호출을 try-catch로 감싸고 상태바에 에러 메시지 표시
- 부분 로드 실패 시 로드된 Shape만 표시 + 경고

## 50MB WASM Loading Strategy

1. **CDN**: opencascade.js WASM을 jsdelivr/unpkg에서 로드
2. **Service Worker**: 버전별 캐시 키 (`occt-wasm-v7.7.0`), 버전 변경 시 캐시 갱신
3. **Progress Bar**: WASM 다운로드 중 진행률 표시
4. **Lazy Init**: WASM 로드 완료 전에도 UI는 즉시 표시
5. **Fallback**: Service Worker 실패 시 CDN에서 직접 fetch

## File Structure

```
opencascade/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── main.ts              # Entry point
│   ├── occ-loader.ts        # opencascade.js 초기화 + WASM 로딩
│   ├── step-reader.ts       # STEP/BREP 파일 파싱
│   ├── topo-explorer.ts     # TopoDS_Shape → 트리 변환
│   ├── mesh-builder.ts      # Shape → Three.js geometry 변환
│   ├── viewer.ts            # Three.js 3D 뷰포트
│   ├── topo-tree.ts         # 토폴로지 트리 UI
│   ├── properties-panel.ts  # 속성 패널
│   └── style.css            # 스타일
├── public/
│   └── sw.js                # Service Worker for WASM caching
└── docs/
    └── plans/
        └── 2026-02-19-occt-web-viewer-design.md
```
