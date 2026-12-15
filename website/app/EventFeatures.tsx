import { BottleArtwork, CocktailArtwork } from "./DrinkArtwork";

function Camera() {
  return (
    <svg className="ef-camera" viewBox="0 0 320 220" aria-hidden="true">
      <defs>
        <linearGradient id="ef-metal" x2="0" y2="1">
          <stop stopColor="#fafafa"/><stop offset=".18" stopColor="#d6d6d2"/>
          <stop offset=".8" stopColor="#bcbcb8"/><stop offset="1" stopColor="#93938f"/>
        </linearGradient>
        <radialGradient id="ef-lens" cx=".38" cy=".32">
          <stop stopColor="#9d96e8"/><stop offset=".32" stopColor="#444362"/>
          <stop offset=".8" stopColor="#1a1924"/><stop offset="1" stopColor="#0d0c11"/>
        </radialGradient>
        <pattern id="ef-grip" width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="#252524"/><circle cx="2" cy="2" r=".85" fill="#40403e"/>
        </pattern>
      </defs>
      <rect x="40" y="16" width="48" height="19" rx="7" fill="#444441"/>
      <rect x="43" y="13" width="42" height="9" rx="4" fill="url(#ef-metal)"/>
      <rect x="12" y="30" width="296" height="178" rx="25" fill="#777773"/>
      <rect x="12" y="26" width="296" height="178" rx="25" fill="url(#ef-metal)"/>
      <path d="M12 79H308V178Q308 190 296 190H24Q12 190 12 178Z" fill="url(#ef-grip)"/>
      <text x="32" y="62" fill="#11110f" fontFamily="Manrope" fontWeight="800" fontSize="23" letterSpacing="-1.4">drink2</text>
      <rect x="230" y="40" width="59" height="25" rx="6" fill="#373735"/>
      <rect x="234" y="44" width="51" height="17" rx="3" fill="#fffbea"/>
      <circle cx="113" cy="54" r="5" fill="#ff5937"/>
      <g transform="translate(171 121)">
        <circle r="81" cy="4" fill="#0005"/><circle r="80" fill="#141413" stroke="#aaa" strokeWidth="2"/>
        <circle r="74" fill="none" stroke="#686864" strokeWidth="7" strokeDasharray="1 2"/>
        <circle r="64" fill="#292927" stroke="#555551" strokeWidth="2"/>
        <circle r="54" fill="#101010"/><circle r="44" fill="url(#ef-lens)" stroke="#38383e" strokeWidth="3"/>
        <circle r="26" fill="#08080d" opacity=".76"/><circle cx="-14" cy="-16" r="9" fill="#fff" opacity=".42"/>
        <circle cx="13" cy="18" r="4" fill="#aaddff" opacity=".45"/>
      </g>
    </svg>
  );
}

export function EventFeatures() {
  return (
    <section className="hm-section ef" id="features" aria-labelledby="hm-more-title">
      <h2 id="hm-more-title" className="hm-heading">Event features</h2>
      <div className="ef-grid">
        <article className="ef-mix">
          <h3>Mix</h3>
          <p>Find step-by-step recipes for cocktails you can make with what you have.</p>
          <div className="ef-glasses" aria-hidden="true">
            <CocktailArtwork name="Mojito" tint="#aace64" height={196} />
            <CocktailArtwork name="Aperol Spritz" tint="#ff812e" height={224} />
            <CocktailArtwork name="Negroni" tint="#ce381c" height={190} />
          </div>
        </article>
        <article className="ef-stock">
          <h3>Bar stock</h3>
          <p>Track each pour and keep your menu in sync with your stock.</p>
          <div className="ef-shelf" aria-hidden="true">
            {([["Gin", "#a2cecb", 82], ["Campari", "#cf3825", 53], ["Vermouth", "#975125", 28]] as const).map(([name, tint, remaining]) =>
              <div key={name}>
                <BottleArtwork itemKey={name.toLowerCase()} tint={tint} height={52} />
                <strong>{name}</strong><span>{remaining}%</span>
                <i><span style={{width: remaining + "%"}} /></i>
              </div>)}
          </div>
        </article>
        <article className="ef-moments">
          <h3>Moments</h3>
          <p>Share photos and clips with all your friends or a few you choose.</p>
          <div className="ef-photo"><Camera /></div>
        </article>
        <article className="ef-games">
          <h3>Party games</h3>
          <p>Pass one phone around or let everyone join from their own device.</p>
          <div className="ef-covers">
            {["likely", "imposter", "quickfire"].map((cover, i) =>
              // eslint-disable-next-line @next/next/no-img-element
              <img key={cover} src={`/games/${cover}.jpg`} loading="lazy" width="260" height="260" alt={["Most Likely To", "Imposter", "Quickfire"][i]} />)}
          </div>
        </article>
      </div>
    </section>
  );
}
