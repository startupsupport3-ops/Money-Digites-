import React from 'react';
import { BackgroundSceneId, useBackgroundScene } from '../hooks/useTheme';

const SCENE_ORBS: Record<
  BackgroundSceneId,
  { topLeft: string; topRight: string; center: string; bottom: string }
> = {
  pearl_aurora: {
    topLeft:
      'radial-gradient(circle, rgba(20, 184, 166, 0.18) 0%, rgba(4, 120, 87, 0.08) 46%, transparent 74%)',
    topRight:
      'radial-gradient(circle, rgba(124, 58, 237, 0.11) 0%, rgba(37, 99, 235, 0.09) 48%, transparent 75%)',
    center:
      'radial-gradient(ellipse, rgba(13, 148, 136, 0.10) 0%, rgba(244, 63, 94, 0.06) 52%, transparent 78%)',
    bottom:
      'radial-gradient(circle, rgba(212, 175, 55, 0.15) 0%, rgba(20, 184, 166, 0.08) 48%, transparent 78%)',
  },
  emerald_silk: {
    topLeft:
      'radial-gradient(circle, rgba(16, 185, 129, 0.22) 0%, rgba(6, 78, 59, 0.10) 48%, transparent 76%)',
    topRight:
      'radial-gradient(circle, rgba(13, 148, 136, 0.15) 0%, rgba(4, 120, 87, 0.09) 50%, transparent 76%)',
    center:
      'radial-gradient(ellipse, rgba(52, 211, 153, 0.12) 0%, rgba(212, 175, 55, 0.06) 52%, transparent 78%)',
    bottom:
      'radial-gradient(circle, rgba(4, 120, 87, 0.16) 0%, rgba(16, 185, 129, 0.08) 48%, transparent 78%)',
  },
  midnight_gold: {
    topLeft:
      'radial-gradient(circle, rgba(212, 175, 55, 0.19) 0%, rgba(4, 120, 87, 0.08) 48%, transparent 76%)',
    topRight:
      'radial-gradient(circle, rgba(245, 158, 11, 0.14) 0%, rgba(180, 83, 9, 0.07) 48%, transparent 76%)',
    center:
      'radial-gradient(ellipse, rgba(212, 175, 55, 0.11) 0%, rgba(13, 148, 136, 0.07) 52%, transparent 78%)',
    bottom:
      'radial-gradient(circle, rgba(212, 175, 55, 0.20) 0%, rgba(6, 78, 59, 0.08) 50%, transparent 78%)',
  },
  sapphire_mist: {
    topLeft:
      'radial-gradient(circle, rgba(37, 99, 235, 0.16) 0%, rgba(13, 148, 136, 0.09) 48%, transparent 76%)',
    topRight:
      'radial-gradient(circle, rgba(14, 165, 233, 0.15) 0%, rgba(99, 102, 241, 0.09) 48%, transparent 76%)',
    center:
      'radial-gradient(ellipse, rgba(20, 184, 166, 0.11) 0%, rgba(37, 99, 235, 0.07) 52%, transparent 78%)',
    bottom:
      'radial-gradient(circle, rgba(212, 175, 55, 0.12) 0%, rgba(37, 99, 235, 0.08) 48%, transparent 78%)',
  },
};

/**
 * Lightweight, GPU-composited Aurora Luxury 3.0 ambient backdrop.
 * Adapts gracefully across Light Mode, Dark Mode, and user-selected Background Scenes.
 */
export const AuroraBackground: React.FC<{ sceneOverride?: BackgroundSceneId }> = React.memo(
  ({ sceneOverride }) => {
    const { scene: activeScene } = useBackgroundScene();
    const scene = sceneOverride || activeScene;
    const palette = SCENE_ORBS[scene] || SCENE_ORBS.pearl_aurora;

    return (
      <div
        aria-hidden="true"
        data-testid="aurora-background"
        data-scene={scene}
        className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none print:hidden"
      >
        {/* Theme & Scene-Aware Luminous Canvas */}
        <div className="absolute inset-0 aurora-base-canvas" />

        {/* Top-left Aurora Wash */}
        <div
          className="aurora-backdrop-orb aurora-mesh-orb absolute -top-36 -left-28 h-[460px] w-[460px] sm:h-[640px] sm:w-[640px] rounded-full blur-3xl opacity-75"
          style={{ background: palette.topLeft }}
        />

        {/* Top-right Aurora Silk */}
        <div
          className="aurora-backdrop-orb aurora-mesh-orb-slow absolute -top-24 -right-28 h-[420px] w-[420px] sm:h-[580px] sm:w-[580px] rounded-full blur-3xl opacity-70"
          style={{ background: palette.topRight }}
        />

        {/* Center Subtle Ribbon */}
        <div
          className="aurora-backdrop-orb aurora-mesh-orb-slow absolute top-[38%] left-[22%] h-[340px] w-[520px] rounded-full blur-3xl opacity-55"
          style={{ background: palette.center }}
        />

        {/* Bottom Warm Gold & Emerald Glow */}
        <div
          className="aurora-backdrop-orb aurora-mesh-orb absolute -bottom-36 left-1/3 h-[380px] w-[540px] rounded-full blur-3xl opacity-75"
          style={{ background: palette.bottom }}
        />
      </div>
    );
  }
);

AuroraBackground.displayName = 'AuroraBackground';
