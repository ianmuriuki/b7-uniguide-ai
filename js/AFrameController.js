/**
 * AFrameController.js — optional A-Frame helper. It does not import the advisor or inference engine;
 * it only consumes the `visualizationData` / result objects returned by AcademicAdvisor.
 *
 * Teammate's scene convention (configurable):
 *   course node entity : <a-entity data-course="COM 316" course-node="code: COM 316"> ... </a-entity>
 *   edge entity (opt.) : <a-entity data-edge="COM 211>COM 316"></a-entity>
 *   HUD text entity    : <a-entity id="xai-hud" text="..."></a-entity>
 */

export const STATUS_COLORS = {
  target: '#477c9d', completed: '#56836b', missing: '#a65b55', unknown: '#b58a43', neutral: '#829097',
  eligible: '#56836b', ineligible: '#a65b55', uncertain: '#b58a43', information: '#477c9d', edge: '#aab4b4', edgeActive: '#9b8355',
};

const hasAFrame = () => typeof AFRAME !== 'undefined';

/** Registers course-node and eligibility-badge components (safe to call more than once). */
export function registerUniGuideComponents() {
  if (!hasAFrame()) return false;
  if (!AFRAME.components['course-node']) {
    AFRAME.registerComponent('course-node', {
      schema: { code: { type: 'string', default: '' }, status: { type: 'string', default: 'neutral' }, label: { type: 'string', default: '' } },
      update(oldData) {
        const color = STATUS_COLORS[this.data.status] || STATUS_COLORS.neutral;
        this.el.setAttribute('material', { color, roughness: 0.58, metalness: 0.08 });
        const scale = this.data.status === 'target' ? 1.08 : 1;
        this.el.setAttribute('scale', `${scale} ${scale} ${scale}`);
        if (oldData.status !== undefined && oldData.status !== this.data.status) this.el.emit('course-status-changed', { code: this.data.code, status: this.data.status });
      },
    });
  }
  if (!AFRAME.components['eligibility-badge']) {
    AFRAME.registerComponent('eligibility-badge', {
      schema: { status: { type: 'string', default: 'information' }, text: { type: 'string', default: '' } },
      update() {
        const color = STATUS_COLORS[this.data.status] || STATUS_COLORS.uncertain;
        this.el.setAttribute('material', 'color', color);
        this.el.setAttribute('text', { value: this.data.text || this.data.status.toUpperCase(), align: 'center', color: '#ffffff', width: 3 });
      },
    });
  }
  return true;
}

export class AFrameController {
  /**
   * @param {object} [options]
   * @param {Element} [options.scene]             defaults to document.querySelector('a-scene')
   * @param {(code:string)=>string} [options.courseSelector]
   * @param {(from:string,to:string)=>string} [options.edgeSelector]
   */
  constructor(options = {}) {
    this.scene = options.scene || (typeof document !== 'undefined' ? document.querySelector('a-scene') : null);
    this.courseSelector = options.courseSelector || ((code) => `[data-course="${code}"]`);
    this.edgeSelector = options.edgeSelector || ((from, to) => `[data-edge="${from}>${to}"]`);
    this.world = null;
    this.courses = [];
    this.onSelect = () => {};
    this.edgeEntities = new Map();
    this.lineEntities = [];
    this.timers = [];
    this.tourTimer = null;
    this.selectedCourse = null;
    this.initialRigPosition = null;
    registerUniGuideComponents();
  }

  /** Populate only the designated empty world container; leave the scene and camera intact. */
  async init({ courses = [], onSelect = () => {} } = {}) {
    if (!this.scene || !hasAFrame()) return false;
    this.world = this.scene.querySelector('#ar-world') || this.scene;
    if (!this.world) return false;
    this.courses = Array.isArray(courses) ? courses.filter((course) => course?.code) : [];
    this.onSelect = typeof onSelect === 'function' ? onSelect : () => {};

    this.world.querySelectorAll('[data-uniguide-generated]').forEach((entity) => entity.remove());
    this.world.querySelectorAll('[data-uniguide-campus]').forEach((entity) => entity.remove());
    this.edgeEntities.clear();
    this.lineEntities = [];
    if (!this._configureRenderer()) return false;
    this._buildCampusEnvironment();

    const years = [...new Set(this.courses.map((course) => Number(course.year) || 0))].sort((a, b) => a - b);
    const positions = new Map();
    years.forEach((year, column) => {
      const group = this.courses.filter((course) => (Number(course.year) || 0) === year);
      group.forEach((course, row) => {
        positions.set(course.code, {
          x: 3.8 + (column - (years.length - 1) / 2) * 1.2,
          y: 0.35 - (row - (group.length - 1) / 2) * 0.62,
          z: -5.2,
        });
      });
    });

    this.courses.forEach((course) => {
      const position = positions.get(course.code);
      const node = document.createElement('a-sphere');
      node.setAttribute('data-uniguide-generated', '');
      node.setAttribute('data-course', course.code);
      node.setAttribute('course-node', { code: course.code, status: 'neutral', label: course.title || course.code });
      node.setAttribute('class', 'clickable');
      node.setAttribute('position', `${position.x} ${position.y} ${position.z}`);
      node.setAttribute('radius', '0.17');
      node.addEventListener('click', (event) => {
        event.stopPropagation();
        this.select(course.code);
        this.onSelect(course.code);
      });
      node.addEventListener('mouseenter', () => node.setAttribute('scale', '1.06 1.06 1.06'));
      node.addEventListener('mouseleave', () => {
        const status = node.getAttribute('course-node')?.status;
        const scale = status === 'target' ? 1.08 : 1;
        node.setAttribute('scale', `${scale} ${scale} ${scale}`);
      });

      const label = document.createElement('a-entity');
      label.setAttribute('data-uniguide-generated', '');
      label.setAttribute('position', '0 -0.3 0.02');
      label.setAttribute('text', {
        value: course.code,
        align: 'center',
        color: '#34444b',
        width: 0.9,
        wrapCount: 12,
      });
      label.setAttribute('scale', '1.35 1.35 1.35');
      node.appendChild(label);
      this.world.appendChild(node);
    });

    this.courses.forEach((course) => {
      (course.prereqs || []).forEach((prerequisite) => {
        const start = positions.get(prerequisite);
        const end = positions.get(course.code);
        if (!start || !end) return;
        const edge = document.createElement('a-entity');
        edge.setAttribute('data-uniguide-generated', '');
        edge.setAttribute('data-edge', `${prerequisite}>${course.code}`);
        edge.setAttribute('line', {
          start: `${start.x} ${start.y} ${start.z}`,
          end: `${end.x} ${end.y} ${end.z}`,
          color: STATUS_COLORS.edge,
        });
        this.world.insertBefore(edge, this.world.firstChild);
        this.edgeEntities.set(`${prerequisite}>${course.code}`, edge);
      });
    });

    const rig = this.scene.querySelector('#ar-rig');
    const rigPosition = rig?.getAttribute('position');
    if (rigPosition) this.initialRigPosition = { x: rigPosition.x, y: rigPosition.y, z: rigPosition.z };
    this.resizeHandler = () => {
      if (typeof this.scene?.resize === 'function') this.scene.resize();
    };
    window.addEventListener('resize', this.resizeHandler);
    return true;
  }

  _configureRenderer() {
    const renderer = this.scene.renderer;
    const THREE = AFRAME.THREE;
    if (!renderer?.getContext?.()) return false;
    if (renderer) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    }

    if (this.previousFog === undefined) {
      this.previousFog = this.scene.getAttribute('fog');
    }
    this.scene.setAttribute('fog', 'type: exponential; color: #e5e9e5; density: 0.012');
    return true;
  }

  _campusEntity(tag, attributes = {}, parent = this.world) {
    const entity = document.createElement(tag);
    entity.setAttribute('data-uniguide-campus', '');
    Object.entries(attributes).forEach(([name, value]) => entity.setAttribute(name, value));
    parent.appendChild(entity);
    return entity;
  }

  _buildCampusEnvironment() {
    const box = (position, size, material, parent = this.world, extra = {}) => this._campusEntity('a-box', {
      position,
      width: size[0],
      height: size[1],
      depth: size[2],
      material,
      ...extra,
    }, parent);
    const stone = 'color: #b7b2a7; roughness: 0.9; metalness: 0.02';
    const trim = 'color: #e3ded2; roughness: 0.84; metalness: 0.02';
    const glass = 'color: #68838a; roughness: 0.38; metalness: 0.12';
    const frame = 'color: #46565a; roughness: 0.52; metalness: 0.18';
    const shadow = 'cast: true; receive: true';

    this._campusEntity('a-entity', { light: { type: 'ambient', color: '#f1f0e9', intensity: 0.82 } });
    this._campusEntity('a-entity', {
      light: {
        type: 'directional',
        color: '#fff4df',
        intensity: 1.45,
        castShadow: true,
        shadowMapWidth: 1024,
        shadowMapHeight: 1024,
        shadowCameraLeft: -12,
        shadowCameraRight: 12,
        shadowCameraTop: 10,
        shadowCameraBottom: -6,
        shadowCameraNear: 0.5,
        shadowCameraFar: 35,
        shadowBias: -0.0004,
        shadowRadius: 4,
      },
      position: '-4 8 3',
    });

    this._campusEntity('a-plane', {
      position: '0 -1.48 -7',
      rotation: '-90 0 0',
      width: 34,
      height: 32,
      material: 'color: #788477; roughness: 0.98; metalness: 0',
      shadow: 'receive: true',
    });
    box('0 -1.36 -10', [10.2, 0.2, 2.5], trim, this.world, { shadow });
    box('0 0.45 -10.5', [9.1, 3.86, 1.45], stone, this.world, { shadow });
    box('0 2.48 -10.5', [9.65, 0.22, 1.8], trim, this.world, { shadow });

    for (const x of [-3.4, -2.25, -1.1, 1.1, 2.25, 3.4]) {
      box(`${x} 0.88 -9.72`, [0.82, 1.08, 0.08], frame);
      box(`${x} 0.88 -9.665`, [0.68, 0.92, 0.035], glass);
      box(`${x} 0.88 -9.635`, [0.035, 0.92, 0.04], trim);
    }

    box('0 -0.57 -9.67', [1.55, 1.82, 0.1], frame);
    box('-0.37 -0.57 -9.6', [0.62, 1.68, 0.04], glass);
    box('0.37 -0.57 -9.6', [0.62, 1.68, 0.04], glass);
    box('0 0.42 -9.48', [2.25, 0.16, 0.4], trim);

    for (const x of [-4.18, 4.18]) {
      box(`${x} 0.48 -9.68`, [0.16, 3.32, 0.14], trim);
    }

    box('0 1.96 -9.69', [3.7, 0.42, 0.12], frame);
    const sign = this._campusEntity('a-entity', {
      position: '0 1.96 -9.6',
      text: { value: 'KARATINA UNIVERSITY', align: 'center', color: '#f1eee4', width: 3.4, wrapCount: 28 },
    });
    sign.setAttribute('scale', '0.72 0.72 0.72');
  }

  findCourse(code) { return this.scene ? this.scene.querySelector(this.courseSelector(code)) : null; }

  select(code) {
    if (!this.findCourse(code)) return false;
    if (this.selectedCourse && this.selectedCourse !== code) this.setCourseStatus(this.selectedCourse, 'neutral');
    this.selectedCourse = code;
    this.setCourseStatus(code, 'target');
    return true;
  }

  onShow() {
    if (typeof this.scene?.resize === 'function') requestAnimationFrame(() => this.scene.resize());
    return Boolean(this.scene);
  }

  forward() { return this._moveRig(0, 0, -0.8); }
  back() { return this._moveRig(0, 0, 0.8); }
  left() { return this._moveRig(-0.8, 0, 0); }
  right() { return this._moveRig(0.8, 0, 0); }

  _moveRig(dx, dy, dz) {
    const rig = this.scene?.querySelector('#ar-rig');
    if (!rig) return false;
    const position = rig.getAttribute('position') || { x: 0, y: 0, z: 0 };
    rig.setAttribute('position', `${position.x + dx} ${position.y + dy} ${position.z + dz}`);
    return true;
  }

  reset() {
    const rig = this.scene?.querySelector('#ar-rig');
    if (!rig || !this.initialRigPosition) return false;
    const { x, y, z } = this.initialRigPosition;
    rig.setAttribute('position', `${x} ${y} ${z}`);
    this.clearHighlights();
    return true;
  }

  tour(active) {
    clearInterval(this.tourTimer);
    this.tourTimer = null;
    if (!active || !this.courses.length) return false;
    let index = 0;
    this.tourTimer = setInterval(() => {
      const course = this.courses[index % this.courses.length];
      this.select(course.code);
      this.updateHud(this.hud, {
        intent: 'guided tour',
        decisionStatus: 'information',
        confidence: '—',
        certaintyFactor: '—',
        visualizationData: { targetCourse: course.code },
      });
      index += 1;
    }, 1400);
    return true;
  }

  react(result) {
    if (!result || result.error) return false;
    this.clearHighlights();
    const visualizationData = result.visualizationData || {};
    const statuses = visualizationData.nodeStatuses || {};
    if (Object.keys(statuses).length) {
      if (result.intent === 'prerequisite_info') this.highlightPrerequisiteChain(visualizationData);
      else this.animateChain(visualizationData);
    } else {
      (visualizationData.highlightEdges || []).forEach(({ from, to }) => this._highlightEdge(from, to));
    }

    const target = visualizationData.targetCourse || visualizationData.prerequisiteTree?.code;
    if (target && ['eligible', 'ineligible', 'uncertain', 'information'].includes(result.decisionStatus)) {
      this.setCourseStatus(target, result.decisionStatus);
    }
    this.showEligibility(result);
    this.updateHud(this.hud || '#xai-hud', result);
    return true;
  }

  setCourseStatus(code, status) {
    const el = this.findCourse(code);
    if (!el) return false;
    if (el.hasAttribute('course-node')) el.setAttribute('course-node', 'status', status);
    else el.setAttribute('material', 'color', STATUS_COLORS[status] || STATUS_COLORS.neutral);
    return true;
  }

  /** Colour every node of a prerequisite chain from result.visualizationData.nodeStatuses. */
  highlightPrerequisiteChain(visualizationData = {}) {
    const statuses = visualizationData.nodeStatuses || {};
    const missingNodes = [];
    Object.entries(statuses).forEach(([code, status]) => { if (!this.setCourseStatus(code, status)) missingNodes.push(code); });
    (visualizationData.highlightEdges || []).forEach(({ from, to }) => this._highlightEdge(from, to));
    return { highlighted: Object.keys(statuses).length - missingNodes.length, missingNodes };
  }

  /** Light the chain one node at a time (leaf prerequisites first). */
  animateChain(visualizationData = {}, delayMs = 350) {
    this.clearTimers();
    const entries = Object.entries(visualizationData.nodeStatuses || {}).reverse();
    entries.forEach(([code, status], i) => this.timers.push(setTimeout(() => this.setCourseStatus(code, status), i * delayMs)));
    (visualizationData.highlightEdges || []).forEach(({ from, to }) => this._highlightEdge(from, to));
    return entries.length;
  }

  _highlightEdge(from, to) {
    const el = this.edgeEntities.get(`${from}>${to}`) || this.scene?.querySelector(this.edgeSelector(from, to));
    if (el) {
      if (el.hasAttribute('line')) el.setAttribute('line', 'color', STATUS_COLORS.edgeActive);
      else el.setAttribute('material', 'color', STATUS_COLORS.edgeActive);
      return;
    }
    const a = this.findCourse(from);
    const b = this.findCourse(to);
    if (!a || !b || !hasAFrame()) return;
    const start = new AFRAME.THREE.Vector3();
    const end = new AFRAME.THREE.Vector3();
    a.object3D.getWorldPosition(start);
    b.object3D.getWorldPosition(end);
    const line = document.createElement('a-entity');
    line.setAttribute('line', `start: ${start.x} ${start.y} ${start.z}; end: ${end.x} ${end.y} ${end.z}; color: ${STATUS_COLORS.edgeActive}`);
    this.scene.appendChild(line);
    this.lineEntities.push(line);
  }

  /** Show the eligibility decision without adding more geometry to the scene. */
  showEligibility(result, badgeSelector = '[eligibility-badge]') {
    const status = result?.decisionStatus || 'uncertain';
    const text = { eligible: 'ELIGIBLE', ineligible: 'NOT ELIGIBLE', uncertain: 'UNCERTAIN', information: 'INFORMATION' }[status] || 'UNCERTAIN';
    const badge = this.scene?.parentElement?.querySelector('[data-scene-status]');
    const sceneBadge = this.scene?.querySelector(badgeSelector);
    if (badge) {
      badge.dataset.status = status;
      badge.textContent = text;
      badge.hidden = false;
    } else if (sceneBadge) {
      sceneBadge.setAttribute('eligibility-badge', { status, text });
    }
    const target = result?.visualizationData?.targetCourse;
    if (target && status !== 'information') this.setCourseStatus(target, status);
    return Boolean(badge || sceneBadge);
  }

  formatHudText(result) {
    if (!result) return '';
    const lines = [`INTENT: ${result.intent || 'unknown'} | ${(result.decisionStatus || 'uncertain').toUpperCase()}`, `CONFIDENCE ${result.confidence ?? '—'}  CF ${result.certaintyFactor ?? '—'}`];
    const tokens = result.visualizationData?.tokens || [];
    if (tokens.length) lines.push('TOKENS: ' + tokens.map((t) => `${t.text}/${t.pos}${t.negated ? '(NEG)' : ''}`).join(' '));
    const entities = result.visualizationData?.entities || [];
    if (entities.length) lines.push('NER: ' + entities.map((e) => `${e.type}=${e.value}`).join(', '));
    if (result.ruleChain?.length) lines.push('RULES: ' + result.ruleChain.map((r) => r.id).join(' → '));
    return lines.join('\n');
  }

  updateHud(entityOrSelector, result) {
    const el = typeof entityOrSelector === 'string' ? this.scene?.querySelector(entityOrSelector) : entityOrSelector;
    if (!el) return false;
    el.setAttribute('text', { value: this.formatHudText(result), color: '#ffffff', width: 4, wrapCount: 48, align: 'left' });
    return true;
  }

  /** Convenience: ask the advisor and update the scene in one call. */
  askAndHighlight(advisor, question, studentProfile, { hudSelector = '#xai-hud', animate = true } = {}) {
    const result = advisor.answerStudentQuestion(question, studentProfile);
    this.clearHighlights();
    if (animate) this.animateChain(result.visualizationData); else this.highlightPrerequisiteChain(result.visualizationData);
    this.showEligibility(result);
    this.updateHud(hudSelector, result);
    return result;
  }

  clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  clearHighlights() {
    this.clearTimers();
    this.lineEntities.forEach((e) => e.parentNode?.removeChild(e));
    this.lineEntities = [];
    this.edgeEntities.forEach((edge) => {
      if (edge.hasAttribute('line')) edge.setAttribute('line', 'color', STATUS_COLORS.edge);
    });
    this.scene?.querySelectorAll('[data-course]').forEach((el) => this.setCourseStatus(el.getAttribute('data-course'), 'neutral'));
    this.selectedCourse = null;
  }

  dispose() {
    this.clearTimers();
    clearInterval(this.tourTimer);
    this.tourTimer = null;
    if (this.resizeHandler) window.removeEventListener('resize', this.resizeHandler);
    this.world?.querySelectorAll('[data-uniguide-generated], [data-uniguide-campus]').forEach((entity) => entity.remove());
    if (this.scene && this.previousFog === null) this.scene.removeAttribute('fog');
    else if (this.scene && this.previousFog) this.scene.setAttribute('fog', this.previousFog);
    this.edgeEntities.clear();
    this.lineEntities = [];
    this.world = null;
  }
}