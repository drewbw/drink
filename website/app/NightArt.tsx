/** Spot illustrations for the three stages of an event. */
export function NightArt({ kind }: { kind: "invite" | "drink" | "camera" }) {
  return (
    <svg viewBox="0 0 300 200" aria-hidden="true" fill="white" stroke="#17171a" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
      <path d="M46 58q0 17-16 19 16 2 16 20 2-18 17-20-15-2-17-19Zm207 55q0 14-13 16 13 2 13 16 2-14 14-16-12-2-14-16Z"/>
      <path d="m239 46 11-12m-4 24 16-3M68 144l-12 11" fill="none"/>
      {kind === "invite" && <g transform="rotate(-13 150 100)">
        <path fill="#17171a" d="M68 73h172v80q0 13-13 13H81q-13 0-13-13Z"/>
        <path d="M64 70 142 23q8-5 16 0l76 47v78q0 12-12 12H76q-12 0-12-12Z"/>
        <rect x="86" y="39" width="126" height="101" rx="9" fill="#d9f37e"/>
        <path fill="#17171a" d="M149 93c-6-6-25-15-25-27 0-14 20-17 25-4 7-13 25-10 25 4 0 12-19 22-25 27Z"/>
        <path d="m64 70 85 54 85-54v78q0 12-12 12H76q-12 0-12-12Z"/>
        <path d="m68 155 73-49q8-5 16 0l73 49"/>
      </g>}
      {kind === "drink" && <g transform="rotate(12 150 100)">
        <circle cx="202" cy="51" r="32" fill="#d9f37e"/>
        <path d="m202 51 1-21m-1 21 18-11m-18 11 20 8m-20-8-17-13"/>
        <path d="M69 53h162l-76 75v38l35 9v4h-80v-4l35-9v-38Z"/>
        <path fill="#aaa4ff" d="M91 69q24-9 58 0t60 0l-59 56Z"/>
        <path d="m100 24 60 75"/>
        <ellipse cx="139" cy="73" rx="17" ry="12" transform="rotate(-35 139 73)" fill="#17171a"/>
        <path stroke="white" d="m132 72 4-3"/>
      </g>}
      {kind === "camera" && <g transform="rotate(-10 150 100)">
        <rect x="71" y="59" width="169" height="110" rx="18" fill="#17171a"/>
        <path d="M83 52h29l12-17h49l12 17h28q18 0 18 18v72q0 18-18 18H83q-18 0-18-18V70q0-18 18-18Z"/>
        <path fill="#aaa4ff" d="M65 83h166v52H65Z"/>
        <circle cx="149" cy="106" r="45"/><circle cx="149" cy="106" r="33" fill="#17171a"/>
        <path d="M130 104q2-14 17-17" stroke="white" fill="none" strokeWidth="6"/>
        <rect x="191" y="63" width="22" height="9" rx="3" fill="#d9f37e"/>
        <path d="M81 43h17v9H81Z"/>
      </g>}
    </svg>
  );
}
