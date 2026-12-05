import { SonicsProvider, useFeel, useSound, useSonics, SonicsButton } from "sonics/react";
import { presets } from "sonics";

const wrap: React.CSSProperties = {
  fontFamily: "system-ui, sans-serif",
  maxWidth: 640,
  margin: "0 auto",
  padding: "48px 24px",
  color: "#eef0f4",
};
const btn: React.CSSProperties = {
  fontFamily: "ui-monospace, monospace",
  fontSize: 14,
  background: "#1a1a23",
  color: "#eef0f4",
  border: "1px solid #2d2d3a",
  borderRadius: 10,
  padding: "10px 16px",
  cursor: "pointer",
};
const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  margin: "12px 0",
};
const muted: React.CSSProperties = { color: "#9a9aab" };

function Demo() {
  const { enabled, toggle, haptics, setHaptics, volume, setVolume, reducedMotion } = useSonics();
  const save = useSound("click");
  // sound + the haptic that belongs to it, one stable trigger
  const saved = useFeel("success");
  const invalid = useFeel("error");
  const coin = useFeel("pop", { haptic: "rigid" }); // or choose the pairing yourself

  return (
    <div style={wrap}>
      <h1 style={{ fontWeight: 640 }}>sonics · React</h1>
      <p style={muted}>
        Every button below plays a synthesised sound. No audio files. The provider keeps the two
        settings — sound and haptics — and remembers what you choose.
      </p>

      <label style={row}>
        <input type="checkbox" checked={enabled} onChange={toggle} /> Sound {enabled ? "on" : "off"}
      </label>
      <label style={row}>
        <input type="checkbox" checked={haptics} onChange={(e) => setHaptics(e.target.checked)} />{" "}
        Haptics {haptics ? "on" : "off"}
      </label>
      {reducedMotion && (
        <p style={muted}>
          Your system asks for reduced motion, so both start off until you turn them on.
        </p>
      )}

      <label style={{ display: "block", margin: "20px 0", ...muted }}>
        Volume {volume.toFixed(2)}
        <input
          type="range"
          min={0}
          max={1.2}
          step={0.01}
          value={volume}
          onChange={(e) => setVolume(parseFloat(e.target.value))}
          style={{ display: "block", width: 240, marginTop: 6 }}
        />
      </label>

      <h3>useSound — a stable trigger, straight onto the handler</h3>
      <button style={btn} onClick={save}>
        Save (click)
      </button>

      <h3 style={{ marginTop: 28 }}>useFeel — the sound and its haptic (try it on a phone)</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button style={btn} onClick={saved}>
          saved
        </button>
        <button style={btn} onClick={invalid}>
          invalid
        </button>
        <button style={btn} onClick={coin}>
          coin
        </button>
      </div>

      <h3 style={{ marginTop: 28 }}>SonicsButton, one per preset</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {(Object.keys(presets) as Array<keyof typeof presets>).map((name) => (
          <SonicsButton key={name} sound={name} style={btn}>
            {name}
          </SonicsButton>
        ))}
      </div>

      <h3 style={{ marginTop: 28 }}>Play on hover</h3>
      <SonicsButton sound="tick" on="hover" style={btn}>
        hover me
      </SonicsButton>
    </div>
  );
}

export default function App() {
  return (
    // "ambient": on an iPhone the sounds mix with the user's music and obey the silent switch
    <SonicsProvider audioSession="ambient">
      <Demo />
    </SonicsProvider>
  );
}
