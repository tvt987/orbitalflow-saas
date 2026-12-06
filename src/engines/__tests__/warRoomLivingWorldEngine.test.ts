import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PHASE_DWELL_SEC,
  LIVING_WORLD_PHASES,
  LIVING_WORLD_PHASE_ORDER,
  advanceLivingWorldState,
  computeDeploymentDrones,
  computeMultiRegionTelemetry,
  computeOperatorsPose,
  createInitialLivingWorldState,
  getNextLivingWorldPhase,
  getPhaseLabel,
  getPhaseSummary,
  selectLivingWorldPhase,
  shouldStepLivingWorld,
  toggleLivingWorldAutoCycle,
} from '../warRoomLivingWorldEngine';

describe('Wave 18 Living World Choreography Director & Actor State Machine', () => {
  it('defines all 4 SaaS Mission Control phases in bilingual EN/VI with zero UI emojis', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    expect(LIVING_WORLD_PHASE_ORDER).toEqual([
      'sprint_dispatch',
      'canary_probe',
      'incident_auto_heal',
      'global_rollout',
    ]);

    for (const id of LIVING_WORLD_PHASE_ORDER) {
      const spec = LIVING_WORLD_PHASES[id];
      expect(spec.id).toBe(id);
      const enLabel = getPhaseLabel(id, 'en');
      const viLabel = getPhaseLabel(id, 'vi');
      const enSummary = getPhaseSummary(id, 'en');
      const viSummary = getPhaseSummary(id, 'vi');
      expect(enLabel.length).toBeGreaterThan(3);
      expect(viLabel.length).toBeGreaterThan(3);
      expect(enSummary.length).toBeGreaterThan(10);
      expect(viSummary.length).toBeGreaterThan(10);
      expect(emojiRe.test(`${enLabel}${viLabel}${enSummary}${viSummary}${spec.directorStatusEn}${spec.opsStatusEn}`)).toBe(false);
    }

    expect(getPhaseLabel('sprint_dispatch', 'en')).toBe('Sprint Dispatch');
    expect(getPhaseLabel('canary_probe', 'en')).toBe('Canary Probe');
    expect(getPhaseLabel('incident_auto_heal', 'en')).toBe('Incident Auto-Heal');
    expect(getPhaseLabel('global_rollout', 'en')).toBe('Global Rollout');
  });

  it('cycles phases deterministically and handles manual phase selection + Auto-Cycle toggle', () => {
    expect(getNextLivingWorldPhase('sprint_dispatch')).toBe('canary_probe');
    expect(getNextLivingWorldPhase('canary_probe')).toBe('incident_auto_heal');
    expect(getNextLivingWorldPhase('incident_auto_heal')).toBe('global_rollout');
    expect(getNextLivingWorldPhase('global_rollout')).toBe('sprint_dispatch');

    const initial = createInitialLivingWorldState();
    expect(initial.phase).toBe('sprint_dispatch');
    expect(initial.autoCycle).toBe(true);
    expect(initial.phaseDwellSec).toBe(DEFAULT_PHASE_DWELL_SEC);

    const selected = selectLivingWorldPhase(initial, 'incident_auto_heal', {
      disableAutoCycle: true,
    });
    expect(selected.phase).toBe('incident_auto_heal');
    expect(selected.autoCycle).toBe(false);
    expect(selected.phaseElapsedSec).toBe(0);
    expect(selected.transitionBlend).toBe(0);

    const reEnabled = toggleLivingWorldAutoCycle(selected);
    expect(reEnabled.autoCycle).toBe(true);
    expect(reEnabled.phase).toBe('incident_auto_heal');
  });

  it('clamps frame delta to 0.05s, auto-advances across all 4 phases, and respects pause & reducedMotion', () => {
    let state = createInitialLivingWorldState('sprint_dispatch', true, 2.0);

    // Massive tab-wake dt (5.0s) must clamp to 0.05s so animations never teleport
    const woken = advanceLivingWorldState(state, 5.0);
    expect(woken.phaseElapsedSec).toBeCloseTo(0.05, 5);
    expect(woken.phase).toBe('sprint_dispatch');

    // Paused state never advances
    const pausedNext = advanceLivingWorldState(woken, 0.04, { paused: true });
    expect(pausedNext).toEqual(woken);

    // Step through a complete 4-phase loop (8.0s total = 160 steps of 0.05s)
    const seenPhases = new Set<string>([state.phase]);
    for (let i = 0; i < 165; i++) {
      state = advanceLivingWorldState(state, 0.05);
      seenPhases.add(state.phase);
    }
    expect(seenPhases.size).toBe(4);
    expect(state.cycleCount).toBeGreaterThanOrEqual(1);

    // Reduced motion keeps phase locked without auto-cycling
    let rmState = createInitialLivingWorldState('canary_probe', true, 2.0);
    for (let i = 0; i < 200; i++) {
      rmState = advanceLivingWorldState(rmState, 0.05, { reducedMotion: true });
    }
    expect(rmState.phase).toBe('canary_probe');
  });

  it('enforces unified rAF gate across document.hidden, IO, user pause, tvt:pause-bg-webgl & reduced motion', () => {
    expect(
      shouldStepLivingWorld({
        isDocumentHidden: false,
        isIntersecting: true,
        isUserPaused: false,
        isHostBgPaused: false,
        prefersReducedMotion: false,
      })
    ).toBe(true);

    expect(
      shouldStepLivingWorld({
        isDocumentHidden: true,
        isIntersecting: true,
        isUserPaused: false,
        isHostBgPaused: false,
        prefersReducedMotion: false,
      })
    ).toBe(false);

    expect(
      shouldStepLivingWorld({
        isDocumentHidden: false,
        isIntersecting: false,
        isUserPaused: false,
        isHostBgPaused: false,
        prefersReducedMotion: false,
      })
    ).toBe(false);

    expect(
      shouldStepLivingWorld({
        isDocumentHidden: false,
        isIntersecting: true,
        isUserPaused: false,
        isHostBgPaused: true,
        prefersReducedMotion: false,
      })
    ).toBe(false);

    expect(
      shouldStepLivingWorld({
        isDocumentHidden: false,
        isIntersecting: true,
        isUserPaused: false,
        isHostBgPaused: false,
        prefersReducedMotion: true,
      })
    ).toBe(false);
  });

  it('drives distinct expressive poses for VP of Engineering & AI Ops Co-Pilot across phases and chaos trips', () => {
    const dispatchPose = computeOperatorsPose(1.5, 'sprint_dispatch', false);
    expect(dispatchPose.director.expression).toBe('confident');
    expect(dispatchPose.opsSpecialist.expression).toBe('focused');
    expect(dispatchPose.director.blinkClosed).toBeGreaterThanOrEqual(0);
    expect(dispatchPose.director.blinkClosed).toBeLessThanOrEqual(1);

    const healPose = computeOperatorsPose(2.2, 'incident_auto_heal', false);
    expect(healPose.director.expression).toBe('alert');
    expect(healPose.opsSpecialist.expression).toBe('alert');
    expect(healPose.opsSpecialist.gestureArmLift).toBeGreaterThan(0.8);

    const rolloutPose = computeOperatorsPose(3.1, 'global_rollout', false);
    expect(rolloutPose.director.expression).toBe('celebrate');
    expect(rolloutPose.opsSpecialist.expression).toBe('celebrate');
    expect(rolloutPose.director.gestureArmLift).toBeGreaterThan(0.5);

    // Circuit breaker trip overrides into alert posture immediately
    const trippedPose = computeOperatorsPose(1.1, 'sprint_dispatch', true);
    expect(trippedPose.director.expression).toBe('alert');
    expect(trippedPose.opsSpecialist.expression).toBe('alert');
  });

  it('activates telemetry probe scan cones, incident heal arcs, and global rollout escorts across autonomous drones', () => {
    const dispatchDrones = computeDeploymentDrones(1.4, 'sprint_dispatch', false);
    expect(dispatchDrones).toHaveLength(4);
    expect(dispatchDrones.some((d) => d.code === 'EPIC-1')).toBe(true);
    expect(dispatchDrones.some((d) => d.healBeamActive)).toBe(false);

    const probeDrones = computeDeploymentDrones(2.5, 'canary_probe', false);
    expect(probeDrones.some((d) => d.lane === 'hover_probe' && d.scanConeActive)).toBe(true);

    const healDrones = computeDeploymentDrones(3.0, 'incident_auto_heal', false);
    const healer = healDrones.find((d) => d.role === 'heal_drone');
    expect(healer).toBeDefined();
    expect(healer!.healBeamActive).toBe(true);
    expect(healer!.lane).toBe('heal_intercept');

    const rolloutDrones = computeDeploymentDrones(4.0, 'global_rollout', false);
    expect(rolloutDrones.filter((d) => d.role === 'rollout_escort').length).toBeGreaterThanOrEqual(3);
  });

  it('updates multi-region rollout telemetry cleanly for probe, hotspot incident, global wave & circuit trip', () => {
    const probeRegions = computeMultiRegionTelemetry(1.2, 'canary_probe', 25, false);
    expect(probeRegions).toHaveLength(3);
    expect(probeRegions.every((r) => r.status === 'probing')).toBe(true);

    const healRegions = computeMultiRegionTelemetry(2.0, 'incident_auto_heal', 25, false);
    const euHotspot = healRegions.find((r) => r.id === 'eu-west')!;
    expect(euHotspot.status).toBe('hotspot');
    expect(euHotspot.p99Ms).toBeGreaterThan(100);

    const greenRegions = computeMultiRegionTelemetry(2.5, 'global_rollout', 25, false);
    expect(greenRegions.every((r) => r.status === 'green_wave' && r.rolloutPct >= 82)).toBe(true);

    const trippedRegions = computeMultiRegionTelemetry(2.5, 'global_rollout', 25, true);
    expect(trippedRegions.every((r) => r.status === 'hotspot' && r.rolloutPct === 0)).toBe(true);
  });
});
