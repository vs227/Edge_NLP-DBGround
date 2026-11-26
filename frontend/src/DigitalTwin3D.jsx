import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

const MACHINE_SPECS = [
  // Row 1 (Back)
  { id: 'M01', name: 'CNC Milling Alpha', type: 'CNC Mill', loc: 'Floor A - Section 1', x: -2.1, z: -2.1 },
  { id: 'M02', name: 'CNC Lathe Beta', type: 'Lathe', loc: 'Floor A - Section 2', x: 0, z: -2.1 },
  { id: 'M03', name: 'Hydraulic Press Gamma', type: 'Hydraulic Press', loc: 'Floor B - Heavy Line', x: 2.1, z: -2.1 },
  
  // Row 2 (Middle)
  { id: 'M04', name: 'Robotic Welder Delta', type: 'Welding Robot', loc: 'Floor B - Assembly', x: -2.1, z: -0.3 },
  { id: 'M05', name: 'Injection Molder Epsilon', type: 'Injection Molder', loc: 'Floor C - Plastics', x: 0, z: -0.3 },
  { id: 'M06', name: 'Laser Cutter Zeta', type: 'Fiber Laser', loc: 'Floor A - Precision', x: 2.1, z: -0.3 },

  // Row 3 (Front)
  { id: 'M07', name: 'Industrial Robot Eta', type: 'Pick & Place', loc: 'Floor B - Packaging', x: -2.1, z: 1.5 },
  { id: 'M08', name: 'Stamping Machine Theta', type: 'Mechanical Press', loc: 'Floor C - Forming', x: 0, z: 1.5 },
  { id: 'M09', name: 'Surface Grinder Iota', type: 'Precision Grinder', loc: 'Floor A - Tooling', x: 2.1, z: 1.5 },

  // Row 4 (Front Lead)
  { id: 'M10', name: 'Packaging Unit Kappa', type: 'Automated Bander', loc: 'Floor C - Logistics', x: 0, z: 3.1 },
]

export default function DigitalTwin3D({ apiUrl, onClose, onQuerySelect, isClosing }) {
  const mountRef = useRef(null)
  const [telemetry, setTelemetry] = useState({})
  const [selectedMachine, setSelectedMachine] = useState(null)
  const [activeMetricLayer, setActiveMetricLayer] = useState('status')

  // Refs for animation loop and interaction to avoid tearing down scene
  const telemetryRef = useRef({})
  const activeMetricLayerRef = useRef('status')
  const selectedIdRef = useRef(null)
  const hoveredIdRef = useRef(null)

  // Keep refs in sync with state
  useEffect(() => {
    telemetryRef.current = telemetry
  }, [telemetry])

  useEffect(() => {
    activeMetricLayerRef.current = activeMetricLayer
  }, [activeMetricLayer])

  useEffect(() => {
    selectedIdRef.current = selectedMachine?.id || null
  }, [selectedMachine])

  useEffect(() => {
    let active = true
    const fetchStatus = async () => {
      try {
        const res = await fetch(`${apiUrl}/status`, { signal: AbortSignal.timeout(3000) })
        if (res.ok) {
          const data = await res.json()
          if (active && data.machines) {
            const map = {}
            data.machines.forEach(m => {
              map[m.machine_id] = m
            })
            setTelemetry(map)
          }
        }
      } catch {
        // offline or fallback
      }
    }

    fetchStatus()
    const timer = setInterval(fetchStatus, 3500)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [apiUrl])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const initialRect = container.getBoundingClientRect()
    const width = initialRect.width || 440
    const height = initialRect.height || 480

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x000000)
    scene.fog = new THREE.FogExp2(0x000000, 0.032)

    // Perfectly framed camera: centered on z=0.5 with high elevation
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100)
    camera.position.set(0, 17.5, 13.5)
    camera.lookAt(0, 0.4, 0.5)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(renderer.domElement)

    const gridHelper = new THREE.GridHelper(18, 18, 0x1f1f1f, 0x0c0c0c)
    gridHelper.position.y = -0.01
    scene.add(gridHelper)

    const planeGeo = new THREE.PlaneGeometry(40, 40)
    const planeMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      roughness: 0.95,
      metalness: 0.05
    })
    const floor = new THREE.Mesh(planeGeo, planeMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.02
    floor.receiveShadow = true
    scene.add(floor)

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.9)
    scene.add(ambientLight)

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.4)
    dirLight.position.set(8, 18, 8)
    dirLight.castShadow = true
    scene.add(dirLight)

    const machineObjects = []
    const raycaster = new THREE.Raycaster()
    const mouse = new THREE.Vector2()

    MACHINE_SPECS.forEach(spec => {
      // Group that moves up smoothly on hover and stays up on click
      const group = new THREE.Group()
      group.position.set(spec.x, 0, spec.z)
      group.userData = { id: spec.id, spec }

      // Ground pedestal base
      const baseGeo = new THREE.BoxGeometry(1.5, 0.14, 1.5)
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x0f0f0f,
        roughness: 0.8,
        metalness: 0.2
      })
      const baseMesh = new THREE.Mesh(baseGeo, baseMat)
      baseMesh.position.y = 0.07
      baseMesh.receiveShadow = true
      group.add(baseMesh)

      // Machine Body
      const bodyGeo = new THREE.BoxGeometry(1.15, 1.05, 1.15)
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x181818,
        roughness: 0.45,
        metalness: 0.55
      })
      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat)
      bodyMesh.position.y = 0.66
      bodyMesh.castShadow = true
      bodyMesh.receiveShadow = true
      group.add(bodyMesh)

      // Top Status Band
      const indicatorGeo = new THREE.BoxGeometry(1.17, 0.09, 1.17)
      const indicatorMat = new THREE.MeshBasicMaterial({ color: 0x333333 })
      const indicatorMesh = new THREE.Mesh(indicatorGeo, indicatorMat)
      indicatorMesh.position.y = 1.23
      group.add(indicatorMesh)

      // Edges wireframe for CAD silhouette
      const edges = new THREE.EdgesGeometry(bodyGeo)
      const lineMat = new THREE.LineBasicMaterial({ color: 0x262626 })
      const wireframe = new THREE.LineSegments(edges, lineMat)
      wireframe.position.y = 0.66
      group.add(wireframe)

      // Ground Target Ring on the floor (illuminates smoothly under hovered/selected machine)
      const ringGeo = new THREE.RingGeometry(0.88, 1.0, 32)
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x444444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0
      })
      const groundRing = new THREE.Mesh(ringGeo, ringMat)
      groundRing.rotation.x = -Math.PI / 2
      groundRing.position.set(spec.x, 0.005, spec.z)
      scene.add(groundRing)

      scene.add(group)
      machineObjects.push({
        group,
        baseMesh,
        bodyMesh,
        indicatorMesh,
        wireframe,
        groundRing,
        spec,
        currentY: 0,
        targetBodyColor: new THREE.Color(0x161616),
        targetWireColor: new THREE.Color(0x262626),
        targetBaseColor: new THREE.Color(0x0f0f0f),
        targetRingColor: new THREE.Color(0x444444),
        targetIndicatorColor: new THREE.Color(0x333333)
      })
    })

    let animId
    const clock = new THREE.Clock()

    const animate = () => {
      animId = requestAnimationFrame(animate)
      const elapsedTime = clock.getElapsedTime()
      const currentTelemetry = telemetryRef.current
      const currentMetricLayer = activeMetricLayerRef.current
      const selectedId = selectedIdRef.current
      const hoveredId = hoveredIdRef.current

      machineObjects.forEach(obj => {
        const id = obj.spec.id
        const tData = currentTelemetry[id]
        const isSelected = selectedId === id
        const isHovered = hoveredId === id

        // Elevation calculation:
        // Hover -> smoothly lifts a little (0.32)
        // Click -> smoothly locks elevated (0.48)
        // Deselect -> smoothly returns to ground (0)
        let targetY = 0
        if (isSelected) {
          targetY = 0.48
        } else if (isHovered) {
          targetY = 0.32
        }

        // Smooth continuous lerp animation for elevation (0.12 ease-out curve)
        obj.currentY += (targetY - obj.currentY) * 0.12
        obj.group.position.y = obj.currentY

        // Status Indicator Color
        let indicatorColor = 0x333333

        if (tData) {
          if (currentMetricLayer === 'status') {
            if (tData.status === 'RUNNING') {
              indicatorColor = 0x2e7d32
              obj.group.position.x = obj.spec.x
            } else if (tData.status === 'WARNING') {
              indicatorColor = 0xd32f2f
              obj.group.position.x = obj.spec.x + Math.sin(elapsedTime * 25) * 0.015
            } else if (tData.status === 'MAINTENANCE') {
              indicatorColor = 0xf57c00
              obj.group.position.x = obj.spec.x
            } else {
              indicatorColor = 0x555555
              obj.group.position.x = obj.spec.x
            }
          } else if (currentMetricLayer === 'temp') {
            const temp = tData.temperature || 40
            if (temp > 80) indicatorColor = 0xd32f2f
            else if (temp > 60) indicatorColor = 0xf57c00
            else indicatorColor = 0x1976d2
            obj.group.position.x = obj.spec.x
          } else if (currentMetricLayer === 'energy') {
            const energy = tData.energy || 20
            if (energy > 70) indicatorColor = 0xe0e0e0
            else if (energy > 40) indicatorColor = 0x888888
            else indicatorColor = 0x333333
            obj.group.position.x = obj.spec.x
          }
        } else {
          obj.group.position.x = obj.spec.x
        }

        // Smooth material color and opacity transitions
        let targetBodyHex = 0x161616
        let targetWireHex = 0x262626
        let targetBaseHex = 0x0f0f0f
        let targetRingHex = 0x444444
        let targetRingOpacity = 0

        if (isSelected) {
          targetBodyHex = 0x383838
          targetWireHex = 0xb4b4b4
          targetBaseHex = 0x222222
          targetRingHex = indicatorColor
          targetRingOpacity = 0.85
        } else if (isHovered) {
          targetBodyHex = 0x282828
          targetWireHex = 0x666666
          targetBaseHex = 0x181818
          targetRingHex = 0x555555
          targetRingOpacity = 0.4
        }

        // Lerp materials for fluid cross-fading
        obj.targetBodyColor.setHex(targetBodyHex)
        obj.bodyMesh.material.color.lerp(obj.targetBodyColor, 0.12)

        obj.targetWireColor.setHex(targetWireHex)
        obj.wireframe.material.color.lerp(obj.targetWireColor, 0.12)

        obj.targetBaseColor.setHex(targetBaseHex)
        obj.baseMesh.material.color.lerp(obj.targetBaseColor, 0.12)

        obj.targetIndicatorColor.setHex(indicatorColor)
        obj.indicatorMesh.material.color.lerp(obj.targetIndicatorColor, 0.12)

        obj.targetRingColor.setHex(targetRingHex)
        obj.groundRing.material.color.lerp(obj.targetRingColor, 0.12)

        obj.groundRing.material.opacity += (targetRingOpacity - obj.groundRing.material.opacity) * 0.12
      })

      renderer.render(scene, camera)
    }

    animate()

    // Raycast helper to find intersecting machine with exact current bounds
    const getIntersectedMachine = (event) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null

      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1

      raycaster.setFromCamera(mouse, camera)
      const meshesToTest = machineObjects.flatMap(o => [o.bodyMesh, o.baseMesh, o.indicatorMesh])
      const intersects = raycaster.intersectObjects(meshesToTest)

      if (intersects.length > 0) {
        const hitMesh = intersects[0].object
        const parentGroup = hitMesh.parent
        if (parentGroup && parentGroup.userData.spec) {
          return parentGroup.userData.spec
        }
      }
      return null
    }

    // Pointer move: elevates machine smoothly on hover
    const handlePointerMove = (event) => {
      const hitSpec = getIntersectedMachine(event)
      if (hitSpec) {
        hoveredIdRef.current = hitSpec.id
        container.style.cursor = 'pointer'
      } else {
        hoveredIdRef.current = null
        container.style.cursor = 'default'
      }
    }

    // Pointer click: toggles machine selection smoothly
    const handleClick = (event) => {
      const hitSpec = getIntersectedMachine(event)
      if (hitSpec) {
        if (selectedIdRef.current === hitSpec.id) {
          // Deselect smoothly if clicking same machine
          setSelectedMachine(null)
          selectedIdRef.current = null
        } else {
          // Select new machine smoothly
          setSelectedMachine(hitSpec)
          selectedIdRef.current = hitSpec.id
        }
      } else {
        // Clicking background floor deselects smoothly
        setSelectedMachine(null)
        selectedIdRef.current = null
      }
    }

    container.addEventListener('pointermove', handlePointerMove)
    container.addEventListener('click', handleClick)

    const handleResize = () => {
      if (!container) return
      const rect = container.getBoundingClientRect()
      const w = rect.width
      const h = rect.height
      if (w > 0 && h > 0) {
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        renderer.setSize(w, h)
      }
    }

    // ResizeObserver ensures canvas updates dynamically when HUD opens/collapses
    const resizeObserver = new ResizeObserver(() => {
      handleResize()
    })
    resizeObserver.observe(container)
    window.addEventListener('resize', handleResize)

    return () => {
      cancelAnimationFrame(animId)
      resizeObserver.disconnect()
      container.removeEventListener('pointermove', handlePointerMove)
      container.removeEventListener('click', handleClick)
      window.removeEventListener('resize', handleResize)
      renderer.dispose()
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement)
      }
    }
  }, []) // Mounts once with ResizeObserver for dynamic responsiveness

  const currentData = selectedMachine ? telemetry[selectedMachine.id] : null

  return (
    <div className={`twin-panel-wrapper ${isClosing ? 'closing' : ''}`}>
      <aside className="twin-side-panel">
        
        {/* Top Header Layer Controls */}
        <div className="twin-header">
          <div className="twin-layer-controls">
            <button
              className={`twin-layer-btn ${activeMetricLayer === 'status' ? 'active' : ''}`}
              onClick={() => setActiveMetricLayer('status')}
            >
              Status
            </button>
            <button
              className={`twin-layer-btn ${activeMetricLayer === 'temp' ? 'active' : ''}`}
              onClick={() => setActiveMetricLayer('temp')}
            >
              Thermal
            </button>
            <button
              className={`twin-layer-btn ${activeMetricLayer === 'energy' ? 'active' : ''}`}
              onClick={() => setActiveMetricLayer('energy')}
            >
              Energy
            </button>
          </div>

          <button className="twin-close-btn" onClick={onClose} title="Hide 3D View">
            Close
          </button>
        </div>

        {/* PERMANENT TOP HUD CARD (Smoothly transitions between idle and selected) */}
        <div className={`twin-top-hud ${selectedMachine ? 'selected-hud' : 'idle-hud'}`}>
          {selectedMachine ? (
            <div className="hud-details-container" key={selectedMachine.id}>
              <div className="hud-card-header">
                <div>
                  <span className="hud-machine-id">{selectedMachine.id}</span>
                  <span className="hud-machine-name">{selectedMachine.name}</span>
                </div>
                <div className="hud-header-right">
                  <span className="hud-selected-tag">Selected</span>
                  <button
                    className="hud-dismiss-btn"
                    onClick={() => {
                      setSelectedMachine(null)
                      selectedIdRef.current = null
                    }}
                    title="Deselect machine"
                  >
                    Deselect
                  </button>
                </div>
              </div>

              <div className="hud-details-grid">
                <div className="hud-stat">
                  <span className="hud-label">Location</span>
                  <span className="hud-val">{selectedMachine.loc}</span>
                </div>
                <div className="hud-stat">
                  <span className="hud-label">Type</span>
                  <span className="hud-val">{selectedMachine.type}</span>
                </div>
                <div className="hud-stat">
                  <span className="hud-label">Status</span>
                  <span className="hud-val status-tag">{currentData?.status || 'RUNNING'}</span>
                </div>
                <div className="hud-stat">
                  <span className="hud-label">Temp</span>
                  <span className="hud-val">{currentData?.temperature ? `${currentData.temperature} C` : 'N/A'}</span>
                </div>
                <div className="hud-stat">
                  <span className="hud-label">Energy</span>
                  <span className="hud-val">{currentData?.energy ? `${currentData.energy} kW` : 'N/A'}</span>
                </div>
                <div className="hud-stat">
                  <span className="hud-label">Vibration</span>
                  <span className="hud-val">{currentData?.vibration ? `${currentData.vibration} mm/s` : 'N/A'}</span>
                </div>
              </div>

              <div className="hud-actions-row">
                <button
                  className="hud-action-chip"
                  onClick={() => onQuerySelect(`What is the latest temperature of ${selectedMachine.id}?`)}
                >
                  Latest
                </button>
                <button
                  className="hud-action-chip"
                  onClick={() => onQuerySelect(`When was ${selectedMachine.id} last maintained?`)}
                >
                  Maintenance
                </button>
                <button
                  className="hud-action-chip"
                  onClick={() => onQuerySelect(`Temperature trend ${selectedMachine.id}`)}
                >
                  Trend
                </button>
              </div>
            </div>
          ) : (
            <div className="hud-empty-hint" key="hint">
              Click any machine to inspect live telemetry
            </div>
          )}
        </div>

        {/* 3D Canvas Area (Completely unobstructed below the top card) */}
        <div className="twin-canvas-container" ref={mountRef}>
          {/* Subtle Legend */}
          <div className="twin-overlay-legend">
            <span className="legend-item"><span className="legend-indicator ind-run"></span> Running</span>
            <span className="legend-item"><span className="legend-indicator ind-warn"></span> Warning</span>
            <span className="legend-item"><span className="legend-indicator ind-maint"></span> Maint</span>
            <span className="legend-item"><span className="legend-indicator ind-idle"></span> Idle</span>
          </div>
        </div>

        {/* Right Edge Soft Gradient Fade to blend seamlessly into chat */}
        <div className="twin-fade-edge" />
      </aside>
    </div>
  )
}
