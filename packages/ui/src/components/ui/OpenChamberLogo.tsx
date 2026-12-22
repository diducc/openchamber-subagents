import React, { useId, useMemo } from 'react';
import { useReducedMotion } from 'motion/react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { useWaitingPhase } from '@/hooks/useDurationTicker';
import { OPEN_CHAMBER_LOGO_ART as ART } from './openChamberLogoArt';

interface OpenChamberLogoProps {
  className?: string;
  width?: number;
  height?: number;
  isAnimated?: boolean;
  variant?: 'default' | 'splash';
}

export const OpenChamberLogo: React.FC<OpenChamberLogoProps> = ({
  className = '',
  width = 70,
  height = 70,
  isAnimated = false,
  variant = 'default',
}) => {
  const { t } = useI18n();
  const themeContext = useOptionalThemeSystem();
  const gradientId = useId();
  const reducedMotion = useReducedMotion();
  const animated = isAnimated && !reducedMotion;
  const litTier = useWaitingPhase(animated, ART.tiers.length);

  const color = useMemo(() => {
    if (variant === 'splash') {
      return 'var(--splash-stroke, var(--surface-foreground))';
    }
    if (themeContext) {
      return themeContext.currentTheme.colors.surface.foreground;
    }
    if (typeof window !== 'undefined') {
      const fromVars = getComputedStyle(document.documentElement).getPropertyValue('--splash-stroke').trim();
      if (fromVars) {
        return fromVars;
      }
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'white' : 'black';
    }
    return 'white';
  }, [themeContext, variant]);

  const tierOpacity = (index: number) => {
    if (!animated) return ART.tierOpacity[index];
    return index === litTier ? ART.tierLit[index] : ART.tierRest[index];
  };

  if (import.meta.env.VITE_DIDUCC_AGENT_CENTER === 'true') {
    return (
      <svg width={width} height={height} viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} role="img" aria-label="Agent Center">
        <rect x="4" y="4" width="248" height="248" rx="58" fill="#121A2B" />
        <path d="M128 45v34m0 98v34M45 128h34m98 0h34M69.3 69.3l24 24m69.4 69.4 24 24m0-117.4-24 24m-69.4 69.4-24 24" stroke="#52617D" strokeWidth="8" strokeLinecap="round" />
        <path d="M107 80h42l27 27v42l-27 27h-42l-27-27v-42z" fill="#263752" stroke="#8EA2C6" strokeWidth="5" strokeLinejoin="round" />
        <path d="M128 103v50m-20-25h40" stroke="#F0F5FF" strokeWidth="10" strokeLinecap="round" />
        <g fill="#61E7C5"><circle cx="128" cy="45" r="13" /><circle cx="128" cy="211" r="13" /></g>
        <g fill="#A78BFA"><circle cx="211" cy="128" r="13" /><circle cx="45" cy="128" r="13" /></g>
        <g fill="#8EA2C6"><circle cx="69.3" cy="69.3" r="8" /><circle cx="186.7" cy="186.7" r="8" /><circle cx="186.7" cy="69.3" r="8" /><circle cx="69.3" cy="186.7" r="8" /></g>
      </svg>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox="-50 -50 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={t('openChamberLogo.aria.logo')}
    >
      <defs>
        {ART.walls.map(({ gradient }, index) => (
          <linearGradient
            key={index}
            id={`${gradientId}-wall-${index}`}
            gradientUnits="userSpaceOnUse"
            x1={gradient.x1}
            y1={gradient.y1}
            x2={gradient.x2}
            y2={gradient.y2}
          >
            {gradient.stops.map(([offset, opacity]) => (
              <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
            ))}
          </linearGradient>
        ))}
      </defs>
      {ART.walls.map(({ path }, index) => (
        <path key={index} d={path} fill={`url(#${gradientId}-wall-${index})`} />
      ))}
      <path d={ART.roof} fill={color} fillOpacity={ART.roofOpacity} />
      {ART.tiers.map((path, index) => (
        <path key={index} d={path} fill={color} fillOpacity={tierOpacity(index)} />
      ))}
      <g fill="none" stroke={color} strokeWidth={ART.stroke} strokeLinejoin="round" strokeLinecap="round">
        {ART.shell.map((path) => (
          <path key={path} d={path} />
        ))}
      </g>
    </svg>
  );
};
