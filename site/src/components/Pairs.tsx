import { useMemo } from "react";
import type { Sound } from "sonics";
import { tactile, tactileNames, type TactileName } from "sonics/presets";
import { hapticSupport, patterns, pulseStarts } from "sonics/haptics";

/** A tick's onset in ms, to the microsecond (0.09 s * 1000 is 90.00000000000001). */
const onsetMs = (at = 0) => Math.round(at * 1e6) / 1e3;

const W = 220;
const H = 48;
const BASE = 32; // the axis: pulses stand on it, tick marks cross it
const GUTTER = 3;

/**
 * One pattern, drawn: every haptic pulse as a bar (as wide as it is long, as
 * tall as it is strong) and every sound tick as a line on the same axis. Where
 * a line stands on the left edge of a bar, the ear and the hand get one event.
 */
function Timeline({ name }: { name: TactileName }) {
  const pulses = patterns[name];
  const starts = pulseStarts(pulses);
  const end = starts[starts.length - 1] + pulses[pulses.length - 1].duration;
  const span = Math.max(end, 60) * 1.06; // a short tap still gets a readable axis
  const x = (ms: number) => GUTTER + (ms / span) * (W - 2 * GUTTER);
  const sound: Sound = tactile[name];
  const ticks = [...new Set(sound.ticks.map((t) => onsetMs(t.at)))];

  return (
    <svg
      className="timeline"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${name}: haptic pulses start at ${starts.join(", ")} ms; sound ticks at ${ticks.join(", ")} ms`}
    >
      <line className="tl-axis" x1={0} x2={W} y1={BASE} y2={BASE} />
      {pulses.map((p, i) => {
        const h = 4 + 22 * p.intensity;
        return (
          <rect
            key={i}
            className="tl-pulse"
            x={x(starts[i])}
            y={BASE - h}
            width={Math.max(1.5, x(starts[i] + p.duration) - x(starts[i]))}
            height={h}
          />
        );
      })}
      {ticks.map((ms) => (
        <g key={ms}>
          <line className="tl-tick" x1={x(ms)} x2={x(ms)} y1={3} y2={BASE + 4} />
          <circle className="tl-dot" cx={x(ms)} cy={3} r={2} />
        </g>
      ))}
      {starts.map((ms) => (
        <text key={ms} className="tl-label" x={x(ms)} y={H - 3}>
          {ms}
        </text>
      ))}
      <text className="tl-label" x={W - GUTTER} y={H - 3} textAnchor="end">
        {end} ms
      </text>
    </svg>
  );
}

const SUPPORT = {
  vibrate: "this browser has the vibration api — on a phone, you will feel these",
  switch: "this is safari with switch controls — an iphone on ios 18+ ticks",
  none: "this browser cannot vibrate — you will hear the sounds, not feel them",
} as const;

export type PairsProps = {
  /** The id of the sound loaded in the designer, e.g. "tactile:success". */
  active: string | null;
  onPick: (name: TactileName) => void;
};

/** The tactile kit: a button per web-haptics preset that plays the sound and fires the haptic. */
export function Pairs({ active, onPick }: PairsProps) {
  const support = useMemo(() => hapticSupport() ?? "none", []);
  return (
    <>
      <div className="pairs">
        {tactileNames.map((name) => {
          const pulses = patterns[name];
          const meta =
            pulses.length === 1
              ? `${pulses[0].duration} ms · ${pulses[0].intensity}`
              : `${pulses.length} pulses`;
          return (
            <button
              key={name}
              className={`pair ${active === `tactile:${name}` ? "on" : ""}`}
              onClick={() => onPick(name)}
            >
              <span className="pair-head">
                <span className="pair-name">{name}</span>
                <span className="pair-meta">{meta}</span>
              </span>
              <Timeline name={name} />
            </button>
          );
        })}
      </div>
      <div className="pairs-legend">
        <span>
          <i className="key key-pulse" /> haptic pulse — width is duration, height is intensity
        </span>
        <span>
          <i className="key key-tick" /> sound tick
        </span>
        <span className={`support ${support}`}>{SUPPORT[support]}</span>
      </div>
    </>
  );
}
