// Warden is the guard who shines a light on the plan. He looks worried when there is a problem.
export function Warden({ worried }: { worried: boolean }) {
  return (
    <svg className={worried ? "warden worried" : "warden"} viewBox="0 0 500 350" aria-hidden="true">
      <g className="beam">
        <path d="M262 192 500 78v236Z" fill="#ffc93c" opacity=".2" />
        <path d="M262 192 500 128v138Z" fill="#ffc93c" opacity=".24" />
      </g>

      {/* The plan: three resources */}
      <path d="M392 150v26M392 212v26" stroke="#fff" strokeWidth="3" strokeDasharray="5 6" />
      <Box y={106} mark="ok" />
      <Box y={174} mark={worried ? "bad" : "ok"} />
      <Box y={242} mark="ok" />

      {/* Legs and boots */}
      <path d="M96 262h40l-4 58H98ZM144 262h40l-2 58h-34Z" fill="#4456c7" />
      <path d="M82 340c0-18 10-24 24-24h28v24ZM146 340v-24h28c14 0 24 6 24 24Z" fill="#ffc93c" />
      {/* Coat */}
      <path d="M92 176c14-14 82-14 96 0l14 96H78Z" fill="#35a56c" />
      <path d="M140 170v102" stroke="#12141d" strokeWidth="3" />
      <path d="M80 244h120v14H78Z" fill="#12141d" />
      <path d="M130 241h20v20h-20Z" fill="#ffc93c" />
      <circle cx="152" cy="196" r="4" fill="#ffc93c" /><circle cx="152" cy="218" r="4" fill="#ffc93c" />
      {/* Arm on the hip */}
      <path d="M96 188 58 222l30 24" fill="none" stroke="#2c8c5b" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
      {/* Arm with the torch */}
      <path d="m182 192 42 6" stroke="#2c8c5b" strokeWidth="24" strokeLinecap="round" />
      <path d="M222 182h28l14-8v36l-14-8h-28Z" fill="#e5e8f0" />
      <circle cx="232" cy="196" r="13" fill="#f4b795" />

      {/* Head */}
      <path d="M126 150h28v24c-8 8-20 8-28 0Z" fill="#dd9a76" />
      <circle cx="140" cy="118" r="43" fill="#f4b795" />
      <circle cx="98" cy="122" r="9" fill="#f4b795" />
      {worried ? (
        <>
          <circle cx="136" cy="116" r="9" fill="#fff" /><circle cx="166" cy="116" r="9" fill="#fff" />
          <circle cx="139" cy="117" r="4.500" fill="#12141d" /><circle cx="169" cy="117" r="4.500" fill="#12141d" />
          <ellipse cx="154" cy="150" rx="6" ry="7" fill="#12141d" />
        </>
      ) : (
        <path d="M128 118q7-8 14 0M160 118q7-8 14 0M142 148q11 9 22 0" fill="none" stroke="#12141d" strokeWidth="3.500" strokeLinecap="round" />
      )}
      <path d="M154 130c-6-6-26-4-34 10 14 3 26 2 34-4 8 6 20 7 34 4-8-14-28-16-34-10Z" fill="#fff" />
      {/* Cap */}
      <path d="M92 98c-6-60 98-66 98-4Z" fill="#ffc93c" />
      <path d="M90 92h100c16 0 26 6 30 14H92c-6 0-8-10-2-14Z" fill="#e5a70f" />
      <path d="M142 56h22v14c0 8-7 12-11 14-4-2-11-6-11-14Z" fill="#f0403a" />

      {worried && <path d="m206 60 8-24M222 74l22-14M190 48l-4-22" stroke="#ffc93c" strokeWidth="5" strokeLinecap="round" />}
      <path d="m24 96 12 10-12 10 12 10-12 10" fill="none" stroke="#f0403a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M36 300c-8-10 6-20 12-10 8-14 26 0 16 10Z" fill="none" stroke="#6d7389" strokeWidth="3" />
    </svg>
  );
}

function Box({ y, mark }: { y: number; mark: "ok" | "bad" }) {
  const bad = mark === "bad";
  return (
    <g transform={`translate(334 ${y})`}>
      <rect width="116" height="42" rx="4" fill={bad ? "#f0403a" : "#fff"} />
      <path d="M44 16h58M44 27h36" stroke={bad ? "#fff" : "#aab1c4"} strokeWidth="5" strokeLinecap="round" />
      {bad
        ? <path d="M22 11v13M22 31v.5" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
        : <path d="m13 21 7 7 12-14" fill="none" stroke="#35a56c" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
    </g>
  );
}
