/* Two visual identities for the same journey. Map-style values live here; page styling is in core.css
   under body.look-ink / body.look-atlas. (Plain JS, not JSON, so it also works when opened from disk.) */
window.JOURNEY_THEMES = {
  ink: {
    label: "Ink",
    bg: "#1a1173", land: "rgba(0,0,0,0)",
    admin1: "rgba(255,255,255,.24)", admin1Dash: [3, 2], admin0: "rgba(255,255,255,.42)", coast: "rgba(255,255,255,.6)", rivers: "rgba(160,200,255,.55)",
    relief: 0.5, reliefMax: 0.85, ranges: 0.45, hachure: "rgba(255,255,255,.75)",
    halo: "#ffffff", haloActive: "#ff4d55", haloHatch: 0,
    extra: "rgba(255,255,255,.75)",
    route: "#e8323b", routeBack: "#ffb3b7", routeBase: "rgba(255,255,255,.7)", routeBaseDash: [2, 2.5], routeCasing: 0, routeWidth: 3.2,
  },
  atlas: {
    label: "Atlas",
    bg: "#060d18", land: "#24364a",
    admin1: "rgba(170,195,220,.2)", admin1Dash: [1, 0], admin0: "rgba(190,210,230,.38)", coast: "rgba(205,222,240,.5)", rivers: "rgba(120,180,225,.6)",
    relief: 0.62, reliefMax: 0.7, ranges: 0.35, hachure: "rgba(214,235,255,.8)",
    halo: "#d6ebff", haloActive: "#ffffff", haloHatch: 0.3,
    extra: "rgba(214,235,255,.8)",
    route: "#7fd6ff", routeBack: "#f2a15a", routeBase: "rgba(127,214,255,.35)", routeBaseDash: [1, 0], routeCasing: 0.55, routeWidth: 2.2,
  },
};
