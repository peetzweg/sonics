import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { SonicsButton, SonicsProvider, useFeel, useSonics, useSound } from "../src/react/index";

// No window, no document, no localStorage, no AudioContext: this is a server.

function Probe() {
  const { enabled, haptics, volume, reducedMotion } = useSonics();
  const click = useSound("click");
  const saved = useFeel("success");
  return createElement(
    "button",
    { onClick: click, onPointerDown: saved },
    JSON.stringify({ enabled, haptics, volume, reducedMotion })
  );
}

const read = (html: string) => JSON.parse(html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"'));

describe("server rendering", () => {
  it("renders the provider without touching a browser", () => {
    expect(typeof window).toBe("undefined");
    const html = renderToString(createElement(SonicsProvider, null, createElement(Probe)));
    expect(read(html)).toEqual({ enabled: true, haptics: true, volume: 1, reducedMotion: false });
  });

  it("renders the defaults it was given — the same thing the first client render will show", () => {
    const html = renderToString(
      createElement(
        SonicsProvider,
        { defaultEnabled: false, defaultHaptics: false, defaultVolume: 0.4 },
        createElement(Probe)
      )
    );
    expect(read(html)).toEqual({
      enabled: false,
      haptics: false,
      volume: 0.4,
      reducedMotion: false,
    });
  });

  it("the hooks work without a provider", () => {
    const html = renderToString(createElement(Probe));
    expect(read(html)).toEqual({ enabled: true, haptics: true, volume: 1, reducedMotion: false });
  });

  it("renders SonicsButton as a plain button, or whatever `as` says", () => {
    expect(renderToString(createElement(SonicsButton, { sound: "tap" }, "Save"))).toBe(
      "<button>Save</button>"
    );
    expect(
      renderToString(createElement(SonicsButton, { as: "a", href: "/next", on: "hover" }, "Next"))
    ).toBe('<a href="/next">Next</a>');
  });
});
