import { MobileControlScheme, SkillHudState } from '../types';

export interface TouchInputSnapshot {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  lookBack: boolean;
}

type RightJoystickRole = 'gas' | 'brake' | 'drift';
type LeftButtonRole = 'front' | 'back';
type RightButtonRole = 'left' | 'right' | 'drift';

export class TouchController {
  private readonly layer: HTMLElement;
  private readonly joystickLayout: HTMLElement;
  private readonly buttonsLayout: HTMLElement;

  // Joystick elements
  private readonly joyZone: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly joyGasBtn: HTMLElement;
  private readonly joyBrakeBtn: HTMLElement;
  private readonly joyDriftBtn: HTMLElement;
  private readonly joySkillBtn: HTMLElement;

  // Buttons scheme elements
  private readonly btnPedalZone: HTMLElement;
  private readonly btnFront: HTMLElement;
  private readonly btnBack: HTMLElement;
  private readonly btnSteerZone: HTMLElement;
  private readonly btnTurnLeft: HTMLElement;
  private readonly btnTurnRight: HTMLElement;
  private readonly btnDriftBar: HTMLElement;
  private readonly btnSkillBtn: HTMLElement;

  private joyPointerId: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private joyAnchorX = 0;
  private joyAnchorY = 0;
  private joySteer = 0;
  private joyThrottle = 0;
  private joyBrake = 0;

  private readonly joyRightPointers = new Map<
    number,
    { startedOn: RightJoystickRole; throttle: boolean; brake: boolean; drift: boolean }
  >();

  private readonly btnLeftPointers = new Map<number, LeftButtonRole>();
  private readonly btnRightPointers = new Map<
    number,
    { startedOn: RightButtonRole; steer: number; drift: boolean }
  >();

  private lookBackHeld = false;
  private scheme: MobileControlScheme = 'joystick';
  private visible = false;

  private readonly maxJoyRadius = 48;

  constructor(
    root: HTMLElement,
    private readonly onActivateSkill: () => void,
  ) {
    this.layer = root.querySelector<HTMLElement>('#touch-layer')!;
    this.joystickLayout = root.querySelector<HTMLElement>('#touch-joystick-layout')!;
    this.buttonsLayout = root.querySelector<HTMLElement>('#touch-buttons-layout')!;

    this.joyZone = root.querySelector<HTMLElement>('#joy-zone')!;
    this.joyBase = root.querySelector<HTMLElement>('#joy-base')!;
    this.joyKnob = root.querySelector<HTMLElement>('#joy-knob')!;
    this.joyGasBtn = root.querySelector<HTMLElement>('#joy-gas')!;
    this.joyBrakeBtn = root.querySelector<HTMLElement>('#joy-brake')!;
    this.joyDriftBtn = root.querySelector<HTMLElement>('#joy-drift')!;
    this.joySkillBtn = root.querySelector<HTMLElement>('#joy-skill')!;

    this.btnPedalZone = root.querySelector<HTMLElement>('#btn-pedal-zone')!;
    this.btnFront = root.querySelector<HTMLElement>('#btn-front')!;
    this.btnBack = root.querySelector<HTMLElement>('#btn-back')!;
    this.btnSteerZone = root.querySelector<HTMLElement>('#btn-steer-zone')!;
    this.btnTurnLeft = root.querySelector<HTMLElement>('#btn-turn-left')!;
    this.btnTurnRight = root.querySelector<HTMLElement>('#btn-turn-right')!;
    this.btnDriftBar = root.querySelector<HTMLElement>('#btn-drift-bar')!;
    this.btnSkillBtn = root.querySelector<HTMLElement>('#btn-skill')!;

    this.bindJoystickEvents();
    this.bindButtonEvents();
    this.bindSkillButtons();

    window.addEventListener('blur', () => this.reset());
  }

  static template(): string {
    return `
      <div class="touch-layer hidden" id="touch-layer">
        <!-- Scheme A: Virtual Joystick (Left) + Skill/Gas/Brake/Drift (Right) -->
        <div class="touch-scheme" id="touch-joystick-layout">
          <div class="touch-left-slot">
            <div class="joy-zone" id="joy-zone" aria-label="Steering Joystick">
              <div class="joy-base" id="joy-base">
                <div class="joy-dir-arrows">
                  <span>◀</span>
                  <span>▶</span>
                </div>
                <div class="joy-knob" id="joy-knob"></div>
              </div>
            </div>
          </div>

          <div class="touch-right-slot">
            <div class="joy-action-cluster" id="joy-action-cluster">
              <div class="mobile-skill-row">
                <button type="button" class="t-pad t-skill-btn" id="joy-skill">
                  <span class="t-skill-cd"></span>
                  <span class="t-skill-icon">💥</span>
                  <span class="t-skill-tag">READY</span>
                </button>
                <button type="button" class="t-pad t-drift-pill" id="joy-drift">🔥 DRIFT</button>
              </div>
              <div class="joy-pedal-row">
                <button type="button" class="t-pad t-brake-pad" id="joy-brake">BRAKE ▼</button>
                <button type="button" class="t-pad t-gas-pad" id="joy-gas">GAS ▲</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Scheme B: Classic Pedals (Left: Front/Back) + Skill/Turn Buttons/Drift (Right) -->
        <div class="touch-scheme hidden" id="touch-buttons-layout">
          <div class="touch-left-slot">
            <div class="btn-pedal-zone" id="btn-pedal-zone">
              <button type="button" class="t-pad t-front-pad" id="btn-front">▲ FRONT</button>
              <button type="button" class="t-pad t-back-pad" id="btn-back">▼ BACK</button>
            </div>
          </div>

          <div class="touch-right-slot">
            <div class="btn-steer-zone" id="btn-steer-zone">
              <div class="mobile-skill-row">
                <button type="button" class="t-pad t-skill-btn" id="btn-skill">
                  <span class="t-skill-cd"></span>
                  <span class="t-skill-icon">💥</span>
                  <span class="t-skill-tag">READY</span>
                </button>
                <button type="button" class="t-pad t-drift-bar" id="btn-drift-bar">🔥 DRIFT</button>
              </div>
              <div class="btn-turn-row">
                <button type="button" class="t-pad t-turn-pad" id="btn-turn-left">◀</button>
                <button type="button" class="t-pad t-turn-pad" id="btn-turn-right">▶</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindSkillButtons(): void {
    const bind = (el: HTMLElement) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onActivateSkill();
      });
    };
    bind(this.joySkillBtn);
    bind(this.btnSkillBtn);
  }

  updateSkillState(state: SkillHudState): void {
    const buttons = [this.joySkillBtn, this.btnSkillBtn];
    const cdFrac =
      state.activeRemaining > 0
        ? 0
        : state.maxCooldown > 0
          ? Math.min(1, state.cooldownRemaining / state.maxCooldown)
          : 0;

    for (const btn of buttons) {
      const iconEl = btn.querySelector<HTMLElement>('.t-skill-icon')!;
      const tagEl = btn.querySelector<HTMLElement>('.t-skill-tag')!;
      const cdEl = btn.querySelector<HTMLElement>('.t-skill-cd')!;

      iconEl.textContent = state.icon;
      tagEl.textContent =
        state.cooldownRemaining > 0
          ? `${Math.ceil(state.cooldownRemaining)}s`
          : state.activeRemaining > 0
            ? state.skillId === 'tar'
              ? 'STOP'
              : `${state.activeRemaining.toFixed(1)}s`
            : state.highlight === 'rammed_penalty'
              ? '2× CD!'
              : state.highlight === 'rammed_boost'
                ? 'BLAST!'
                : 'SKILL';

      cdEl.style.height = `${Math.round(cdFrac * 100)}%`;

      btn.classList.toggle('on-cd', state.cooldownRemaining > 0 && state.activeRemaining <= 0);
      btn.classList.toggle('hl-rammed-boost', state.highlight === 'rammed_boost');
      btn.classList.toggle('hl-rammed-penalty', state.highlight === 'rammed_penalty');
      btn.classList.toggle('hl-active-toggle', state.highlight === 'active_toggle');
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.layer.classList.toggle('hidden', !visible);
    if (!visible) {
      this.reset();
    }
  }

  setScheme(scheme: MobileControlScheme): void {
    if (this.scheme !== scheme) {
      this.reset();
    }
    this.scheme = scheme;
    this.joystickLayout.classList.toggle('hidden', scheme !== 'joystick');
    this.buttonsLayout.classList.toggle('hidden', scheme !== 'buttons');
  }

  setLookBackHeld(held: boolean): void {
    this.lookBackHeld = held;
  }

  reset(): void {
    this.joyPointerId = null;
    this.joySteer = 0;
    this.joyThrottle = 0;
    this.joyBrake = 0;
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.joyBase.classList.remove('active');

    this.joyRightPointers.clear();
    this.btnLeftPointers.clear();
    this.btnRightPointers.clear();
    this.lookBackHeld = false;

    this.syncVisualStates();
  }

  getSnapshot(): TouchInputSnapshot {
    if (!this.visible) {
      return { throttle: 0, brake: 0, steer: 0, drift: false, lookBack: false };
    }

    if (this.scheme === 'joystick') {
      let throttle = this.joyThrottle;
      let brake = this.joyBrake;
      let drift = false;

      for (const entry of this.joyRightPointers.values()) {
        if (entry.throttle) throttle = 1;
        if (entry.brake) brake = 1;
        if (entry.drift) drift = true;
      }

      return {
        throttle,
        brake,
        steer: this.joySteer,
        drift,
        lookBack: this.lookBackHeld,
      };
    }

    let throttle = 0;
    let brake = 0;
    for (const role of this.btnLeftPointers.values()) {
      if (role === 'front') throttle = 1;
      else if (role === 'back') brake = 1;
    }

    let explicitSteer = 0;
    let hasExplicitTurn = false;
    let barSteer = 0;
    let drift = false;

    for (const entry of this.btnRightPointers.values()) {
      if (entry.drift) drift = true;
      if (entry.startedOn === 'left' || entry.startedOn === 'right') {
        hasExplicitTurn = true;
        explicitSteer += entry.steer;
      } else {
        barSteer = entry.steer;
      }
    }

    const steer = Math.max(-1, Math.min(1, hasExplicitTurn ? explicitSteer : barSteer));

    return {
      throttle,
      brake,
      steer,
      drift,
      lookBack: this.lookBackHeld,
    };
  }

  private bindJoystickEvents(): void {
    this.joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.joyPointerId !== null) return;

      this.joyPointerId = e.pointerId;
      try {
        this.joyZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic event environments without pointer capture support
      }

      const rect = this.joyZone.getBoundingClientRect();
      this.joyCenterX = rect.left + rect.width * 0.5;
      this.joyCenterY = rect.top + rect.height * 0.5;

      const offX = e.clientX - this.joyCenterX;
      const offY = e.clientY - this.joyCenterY;
      const offDist = Math.hypot(offX, offY);
      const maxAnchorShift = 20;
      if (offDist > maxAnchorShift) {
        this.joyAnchorX = this.joyCenterX + (offX / offDist) * maxAnchorShift;
        this.joyAnchorY = this.joyCenterY + (offY / offDist) * maxAnchorShift;
      } else {
        this.joyAnchorX = e.clientX;
        this.joyAnchorY = e.clientY;
      }

      this.joyBase.classList.add('active');
      this.updateJoystickFromPointer(e.clientX, e.clientY);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.updateJoystickFromPointer(e.clientX, e.clientY);
    });

    const releaseJoy = (e: PointerEvent): void => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.joySteer = 0;
      this.joyThrottle = 0;
      this.joyBrake = 0;
      this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
      this.joyBase.classList.remove('active');
    };
    this.joyZone.addEventListener('pointerup', releaseJoy);
    this.joyZone.addEventListener('pointercancel', releaseJoy);

    const bindJoyRight = (el: HTMLElement, role: RightJoystickRole): void => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture limitations
        }
        this.joyRightPointers.set(e.pointerId, {
          startedOn: role,
          throttle: role === 'gas',
          brake: role === 'brake',
          drift: role === 'drift',
        });
        this.syncVisualStates();
      });

      el.addEventListener('pointermove', (e) => {
        const entry = this.joyRightPointers.get(e.pointerId);
        if (!entry) return;
        const driftRect = this.joyDriftBtn.getBoundingClientRect();
        const gasRect = this.joyGasBtn.getBoundingClientRect();
        const overDrift =
          e.clientY <= driftRect.bottom + 8 &&
          e.clientX >= driftRect.left - 16 &&
          e.clientX <= driftRect.right + 16;
        const overGas = e.clientX >= gasRect.left - 10 && e.clientY >= gasRect.top - 8;

        if (entry.startedOn === 'gas') {
          entry.throttle = true;
          entry.drift = overDrift;
        } else if (entry.startedOn === 'brake') {
          entry.brake = !overDrift;
          entry.drift = overDrift;
        } else {
          entry.drift = true;
          entry.throttle = overGas;
        }
        this.syncVisualStates();
      });

      const release = (e: PointerEvent): void => {
        if (this.joyRightPointers.delete(e.pointerId)) {
          this.syncVisualStates();
        }
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    bindJoyRight(this.joyGasBtn, 'gas');
    bindJoyRight(this.joyBrakeBtn, 'brake');
    bindJoyRight(this.joyDriftBtn, 'drift');
  }

  private updateJoystickFromPointer(clientX: number, clientY: number): void {
    let dx = clientX - this.joyAnchorX;
    let dy = clientY - this.joyAnchorY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.maxJoyRadius) {
      dx = (dx / dist) * this.maxJoyRadius;
      dy = (dy / dist) * this.maxJoyRadius;
    }

    this.joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;

    const nx = dx / this.maxJoyRadius;
    const ny = dy / this.maxJoyRadius;

    const dead = 0.1;
    const absX = Math.abs(nx);
    if (absX <= dead) {
      this.joySteer = 0;
    } else {
      const norm = (absX - dead) / (1 - dead);
      this.joySteer = -Math.sign(nx) * Math.pow(norm, 1.15);
    }

    if (ny < -0.32) {
      this.joyThrottle = Math.min(1, (-ny - 0.32) / 0.55);
      this.joyBrake = 0;
    } else if (ny > 0.42) {
      this.joyThrottle = 0;
      this.joyBrake = Math.min(1, (ny - 0.42) / 0.5);
    } else {
      this.joyThrottle = 0;
      this.joyBrake = 0;
    }
  }

  private bindButtonEvents(): void {
    const pickPedalRole = (clientY: number): LeftButtonRole => {
      const frontRect = this.btnFront.getBoundingClientRect();
      const backRect = this.btnBack.getBoundingClientRect();
      const splitY = (frontRect.bottom + backRect.top) * 0.5;
      return clientY <= splitY ? 'front' : 'back';
    };

    this.btnPedalZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        this.btnPedalZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture limitations
      }
      this.btnLeftPointers.set(e.pointerId, pickPedalRole(e.clientY));
      this.syncVisualStates();
    });

    this.btnPedalZone.addEventListener('pointermove', (e) => {
      if (!this.btnLeftPointers.has(e.pointerId)) return;
      e.preventDefault();
      this.btnLeftPointers.set(e.pointerId, pickPedalRole(e.clientY));
      this.syncVisualStates();
    });

    const releaseLeft = (e: PointerEvent): void => {
      if (this.btnLeftPointers.delete(e.pointerId)) {
        this.syncVisualStates();
      }
    };
    this.btnPedalZone.addEventListener('pointerup', releaseLeft);
    this.btnPedalZone.addEventListener('pointercancel', releaseLeft);

    const bindRightBtn = (el: HTMLElement, role: RightButtonRole): void => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture limitations
        }

        let steer = 0;
        if (role === 'left') {
          steer = 1;
        } else if (role === 'right') {
          steer = -1;
        } else {
          const zoneRect = this.btnSteerZone.getBoundingClientRect();
          const midX = zoneRect.left + zoneRect.width * 0.5;
          steer = e.clientX <= midX ? 1 : -1;
        }

        this.btnRightPointers.set(e.pointerId, {
          startedOn: role,
          steer,
          drift: role === 'drift',
        });
        this.syncVisualStates();
      });

      el.addEventListener('pointermove', (e) => {
        const entry = this.btnRightPointers.get(e.pointerId);
        if (!entry) return;

        const zoneRect = this.btnSteerZone.getBoundingClientRect();
        const driftRect = this.btnDriftBar.getBoundingClientRect();
        const midX = zoneRect.left + zoneRect.width * 0.5;
        const overDrift = e.clientY <= driftRect.bottom + 8;

        if (entry.startedOn === 'left' || entry.startedOn === 'right') {
          entry.drift = overDrift;
          entry.steer = e.clientX <= midX ? 1 : -1;
        } else {
          entry.drift = true;
          entry.steer = e.clientX <= midX ? 1 : -1;
        }
        this.syncVisualStates();
      });

      const release = (e: PointerEvent): void => {
        if (this.btnRightPointers.delete(e.pointerId)) {
          this.syncVisualStates();
        }
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    bindRightBtn(this.btnTurnLeft, 'left');
    bindRightBtn(this.btnTurnRight, 'right');
    bindRightBtn(this.btnDriftBar, 'drift');
  }

  private syncVisualStates(): void {
    const snap = this.getSnapshot();
    this.joyGasBtn.classList.toggle('pressed', snap.throttle > 0.5);
    this.joyBrakeBtn.classList.toggle('pressed', snap.brake > 0.5);
    this.joyDriftBtn.classList.toggle('pressed', snap.drift);

    this.btnFront.classList.toggle('pressed', snap.throttle > 0.5);
    this.btnBack.classList.toggle('pressed', snap.brake > 0.5);
    this.btnTurnLeft.classList.toggle('pressed', snap.steer > 0.25);
    this.btnTurnRight.classList.toggle('pressed', snap.steer < -0.25);
    this.btnDriftBar.classList.toggle('pressed', snap.drift);
  }
}
