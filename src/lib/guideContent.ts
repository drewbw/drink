import type { Ionicons } from '@expo/vector-icons';

/**
 * Everything the "How drink2 works" guide says. Edit the words here; GuideScreen only lays them out.
 *
 * Inline **double asterisks** make a phrase bold. Keep paragraphs short and every statement true to
 * the app: if a feature changes, change it here too.
 */
export type GuideIcon = keyof typeof Ionicons.glyphMap;

export type GuideBlock =
  | { type: 'p'; text: string }
  | { type: 'sub'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'steps'; items: string[] }
  | { type: 'pairs'; rows: Array<[string, string]> }
  | { type: 'tip'; text: string };

export type GuideSection = {
  id: string;
  title: string;
  /** Short label for the topic chip. */
  chip: string;
  summary: string;
  icon: GuideIcon;
  blocks: GuideBlock[];
};

export type GuideFaq = { q: string; a: string };

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'start',
    title: 'Getting started',
    chip: 'Start',
    summary: 'What drink2 is, signing in and finding your way around.',
    icon: 'sparkles-outline',
    blocks: [
      { type: 'p', text: 'drink2 runs the drinks at parties and events. **Guests** request drinks from their phone, **bartenders** make them from a live queue, and **hosts** run the night. It also does Stayovers for overnight guests, and Moments for photos with friends.' },
      { type: 'sub', text: 'Signing in' },
      { type: 'bullets', items: [
        '**Google:** tap Continue with Google on the sign in or sign up page.',
        '**Email:** sign up with your name, a handle, your email and a password of at least 8 characters, then confirm from the email we send.',
        '**Guest:** open a guest invite link without an account and just tell the bar what to call you. No password, no email.',
      ] },
      { type: 'tip', text: 'A guest account has no email to sign back in with, so logging out ends it for good. Create an account to keep your profile, drink history and friends.' },
      { type: 'sub', text: 'Finding your way around' },
      { type: 'bullets', items: [
        '**Home** has Join an event and Create an event, your live event, any Stayover, friend requests, bar invitations and recent activity.',
        'Tap your **profile** picture at the top of Home to see your profile.',
        '**Swipe right** on Home for **Mix**, or **swipe left** for Moments.',
        '**Mix:** tick what’s on your shelf at home, tell it what you’re craving, and see every cocktail you can make, with flavour, difficulty, ingredients, method and ratings from other drink2 members.',
      ] },
    ],
  },
  {
    id: 'profile',
    title: 'Your profile and ranks',
    chip: 'Profile',
    summary: 'The blue tick, flags, Elite and bartender ranks.',
    icon: 'person-circle-outline',
    blocks: [
      { type: 'p', text: 'Your profile shows your name, @handle, bio, location and four counts: **Events**, **Drinks** (ordered), **Poured** and **Friends**. Tap a count to see the list behind it. Tap the pencil to edit, and the cog for settings.' },
      { type: 'sub', text: 'The verified tick' },
      { type: 'p', text: 'The blue tick appears beside your name once you have been to **more than five events** and have **at least one friend**. It is earned automatically: there is nothing to apply for.' },
      { type: 'sub', text: 'National flag' },
      { type: 'p', text: 'In Edit profile, turn on **Show national flag** and pick your country. It sits beside your name.' },
      { type: 'sub', text: 'Platinum diamond' },
      { type: 'p', text: '**drink2 Platinum** members can show a **blue diamond** beside their name. Turn it on or off in Edit profile or Settings. Platinum also unlocks the leaderboard (the medal on Home). Join from the bottom of your profile.' },
      { type: 'sub', text: 'Bartender ranks' },
      { type: 'p', text: 'Every drink you serve counts towards your rank. Your current rank and progress to the next one show on your profile.' },
      { type: 'pairs', rows: [
        ['Rookie', '0 drinks'],
        ['Apprentice', '10 drinks'],
        ['Pro', '25 drinks'],
        ['Champion', '50 drinks'],
        ['Master', '100 drinks'],
        ['Mythic', '250 drinks'],
        ['Elite', '1,000 drinks'],
      ] },
      { type: 'sub', text: 'Elite and the diamond' },
      { type: 'p', text: 'Elite is the highest rank. You reach it by pouring **1,000 drinks**, or it can be **awarded**. Elite members get the Elite badge on their profile.' },
    ],
  },
  {
    id: 'events',
    title: 'Events',
    chip: 'Events',
    summary: 'Creating, joining, roles, ending and Wrapped.',
    icon: 'calendar-outline',
    blocks: [
      { type: 'sub', text: 'Creating an event' },
      { type: 'steps', items: [
        'On Home, tap **Create event**.',
        'Name it and pick a type: **Party**, **Wedding**, **Meal** or **Other**. (Stayover is for overnight guests: see Stayovers.)',
        'Choose when: **Now** (starts live), **Tonight** (7:00 PM) or **Schedule** to pick a date and time.',
        'Pick your own role, and add hosts, bartenders and guests from your friends or with a role QR code.',
        'Tap **Create event**.',
      ] },
      { type: 'p', text: '**Auto stock bar** (on by default) fills the bar with the drink2 default preset, so guests can order straight away. You can change the stock any time.' },
      { type: 'sub', text: 'Joining an event' },
      { type: 'bullets', items: [
        '**Code:** tap Join an event and type the eight-character code.',
        '**QR:** scan the code on someone’s phone or a printed sign.',
        '**Link:** open an invite link. It works in the app, or in a browser at drink2.co if you don’t have the app.',
      ] },
      { type: 'p', text: 'The event code joins you as a guest. A **role QR code** joins you straight in as that role, such as bartender.' },
      { type: 'sub', text: 'Roles' },
      { type: 'pairs', rows: [
        ['Host', 'Manages the event, people and the bar.'],
        ['Bartender', 'Serves drinks from the queue and manages stock.'],
        ['Guest', 'Orders drinks, adds photos and joins in.'],
      ] },
      { type: 'sub', text: 'Switching roles' },
      { type: 'p', text: 'Tap yourself in **Who is here** to open your event profile, then **Change role**. Hosts and bartenders can switch straight away. A guest asking to join the bar team sends a request that a host approves. If you were on the bar team before, you go straight back.' },
      { type: 'sub', text: 'Public or private' },
      { type: 'bullets', items: [
        '**Public:** the title and date can appear on your profile. Joining still needs an invitation.',
        '**Private:** profile visitors only see “Private event”.',
        'Set it when you create the event, or later with the lock in your event history.',
      ] },
      { type: 'sub', text: 'Event history' },
      { type: 'p', text: 'Your profile’s **Events** row opens your history, split into **Upcoming** and **Past**. Removing an event takes it off your list; it stays for everyone else. If you created it, removing it deletes it.' },
      { type: 'sub', text: 'Leaving and ending' },
      { type: 'bullets', items: [
        '**Leave event** is at the bottom of the Overview. You can rejoin with the code or QR while it is still running.',
        'If you created the event and leave, it is handed to another host or bartender. If nobody else can run it, end it instead.',
        'Hosts tap **End event** when the night is over. The dashboard and gallery stay available afterwards.',
      ] },
      { type: 'sub', text: 'Wrapped' },
      { type: 'p', text: 'When an event ends, **Wrapped** tells the story of the night: drinks poured, the drink of the night, the top bartender and more. Open it from the event’s Overview.' },
      { type: 'bullets', items: [
        'Pick a style: **Classic**, **Receipt**, **Headline**, **Snapshot** or **Film**.',
        'Choose **Post** (4 by 5) or **Story** (9 by 16).',
        'Share it, or save it to your photos.',
      ] },
    ],
  },
  {
    id: 'ordering',
    title: 'Ordering drinks',
    chip: 'Ordering',
    summary: 'Build a drink, cocktails, coffee and order status.',
    icon: 'wine-outline',
    blocks: [
      { type: 'p', text: 'In an event, tap **Request a drink**. There are four tabs: **Your mix**, **Cocktails**, **Coffee** and **Recent**.' },
      { type: 'sub', text: 'Your mix' },
      { type: 'bullets', items: [
        'Choose a base (or alcohol free), then a mixer.',
        'No mixer with ice makes it **on the rocks**.',
        '**Pour strength** sets the base spirit’s share of the mix. It is not the ABV.',
        'Out-of-stock drinks are marked, so you know what the bar has.',
      ] },
      { type: 'sub', text: 'Cocktails and coffee' },
      { type: 'p', text: 'The cocktail menu shows what the bar can make from its stock, plus house recipes. Search by name or ingredient.' },
      { type: 'p', text: 'Coffee only appears when the bar has stocked it (beans and milk). Otherwise you’ll see “Coffee isn’t on tonight”. The menu runs from flat whites and lattes to iced long blacks, hot chocolate, chai and matcha.' },
      { type: 'sub', text: 'How you get it' },
      { type: 'bullets', items: [
        '**Bring it to me** or **I’ll pick it up**.',
        'Add a **special request** for anything the bar should know.',
        'Tap **Save this drink** to find it again in Recent.',
      ] },
      { type: 'sub', text: 'After you order' },
      { type: 'bullets', items: [
        'Home shows **Your drink is coming** while it’s in the queue.',
        'The event shows **Being made now**, with who is on it and how long ago you ordered.',
        '**Hurry them up** nudges the bar once. **Cancel order** takes it off the queue.',
        'You’re notified when it’s **delivered** or **ready for collection**.',
      ] },
      { type: 'sub', text: 'Specials and rounds' },
      { type: 'p', text: 'The bar may post a **limited drink** with a few spots: first to claim gets one. Or a bartender may open a **round**, where everyone gets an invitation to choose a drink. Both come with a notification.' },
    ],
  },
  {
    id: 'bar',
    title: 'Running the bar',
    chip: 'The bar',
    summary: 'The queue, walk-ups, stock and presets.',
    icon: 'beer-outline',
    blocks: [
      { type: 'p', text: 'Hosts and bartenders get the **Orders** and **Stock** tabs.' },
      { type: 'sub', text: 'The order queue' },
      { type: 'bullets', items: [
        'Switch between **grid** and **list** view. Your phone remembers it.',
        'Tap **Mark as delivered** when a drink goes out. Pick-up orders show a **PICK UP** tag and **Mark as ready** instead.',
        'Made a mistake? Tap **Undo** before its bar runs out.',
      ] },
      { type: 'sub', text: 'Walk-up orders' },
      { type: 'p', text: 'Tap the **+** in Orders to add a new order for someone who walked up to the bar. Search for them by name or @handle, or just type a name. From here you can also start a **bartender round** or a **limited drink**.' },
      { type: 'p', text: 'The **runner mode** switch in Orders returns you to the drink picker after each order, which is quick when you’re taking several.' },
      { type: 'sub', text: 'Stock' },
      { type: 'bullets', items: [
        'Tap the **beer icon** in Orders, or open the Stock tab, to stock pours, mixers, water, coffee and cocktails.',
        'Stock a spirit and a mixer and the cocktails you can pour appear on their own. Add your own drinks and house cocktails too.',
        '**Let guests order anything** opens the full menu to guests.',
        '**Stock presets** apply a whole bar in one tap. Save your own to reuse at every event.',
        '**Auto quantity** keeps stock levels up to date for you, with an adjustable usage rate.',
      ] },
      { type: 'sub', text: 'Coffee' },
      { type: 'p', text: 'Add espresso beans and a milk in the Coffee section to switch the coffee menu on for guests.' },
      { type: 'sub', text: 'Printable sign' },
      { type: 'p', text: 'Save a clean A4 sign with your event’s QR to stick on the bar. Anyone can scan it and order without finding you first.' },
    ],
  },
  {
    id: 'night',
    title: 'Announcements, photos and games',
    chip: 'The night',
    summary: 'Updates for the group, the gallery, games and stats.',
    icon: 'megaphone-outline',
    blocks: [
      { type: 'sub', text: 'Announcements' },
      { type: 'p', text: 'Tap the megaphone beside **Total drinks served** to share an update with everyone in the event. Hold an announcement to react. **Seen by** shows who has read it.' },
      { type: 'sub', text: 'Photos and gallery' },
      { type: 'bullets', items: [
        'The **drink2 camera** puts photos straight into the shared gallery.',
        'You can also upload from your photos while the event is running.',
        'Select photos to save them to your phone. Hosts can delete photos for everyone.',
      ] },
      { type: 'sub', text: 'Party games' },
      { type: 'p', text: 'Open **Games** from the Overview. Play **pass the phone** (no connection needed once you start) or open an **online lobby** that everyone joins from their own phone.' },
      { type: 'p', text: 'Games include Most Likely To, Imposter, Heist, Never Have I Ever, Would You Rather, Hot Takes, Quickfire, Charades, Taboo and Mind Meld. Sip rules are optional, and you can skip any question. Cops & Robbers is a real-world chase played outside: the host draws a boundary on the map, robbers get a head start, and cops get a location ping on a timer. A robber who spends 20 seconds outside the boundary is caught. Your location is only used while a chase is running, keeps updating with your phone locked, and stops when the chase ends.' },
      { type: 'sub', text: 'Event stats' },
      { type: 'p', text: 'The chart icon at the top of an event opens playful stats, like the sugar consumed and how tall a tower of cups would be. They’re estimates for fun, not a measure of what anyone drank.' },
    ],
  },
  {
    id: 'stayovers',
    title: 'Stayovers',
    chip: 'Stayovers',
    summary: 'For friends staying the night.',
    icon: 'bed-outline',
    blocks: [
      { type: 'p', text: 'A Stayover holds everything overnight guests need: the Wi-Fi, address, door code, where they’re sleeping and house notes. Stayovers are **always private**: only people in it can see the details.' },
      { type: 'p', text: 'A Stayover sits alongside a party, so you can be in both at once. It only has **hosts** and **guests**.' },
      { type: 'sub', text: 'Setting one up' },
      { type: 'steps', items: [
        'Tap **Create event** and choose **Stayover**.',
        'Add check-in and check-out times, and tick the rooms guests can use.',
        'Fill in the stay details and invite guests with the code, link, QR or printable sign.',
      ] },
      { type: 'sub', text: 'Stay details' },
      { type: 'bullets', items: [
        '**Your phone number**, so guests can call or text you.',
        '**Wi-Fi** name and password (guests copy it in one tap).',
        '**Address** with directions, plus the **door or gate code**.',
        '**House notes**, sleeping notes, what you’ve provided, what to bring and an emergency contact.',
      ] },
      { type: 'sub', text: 'Rooms and households' },
      { type: 'bullets', items: [
        'Rooms are saved to your account with a photo, beds and notes, so you set them up once.',
        'Guests can start a **household** to be roomed with family or friends, and add people without the app, like kids.',
        'Tap a guest to message them, **allocate a room** or move them between households. Allocating a household rooms everyone at once.',
      ] },
      { type: 'sub', text: 'Requests and announcements' },
      { type: 'bullets', items: [
        'Guests tap **Request something** to ask for a towel, a charger or anything else.',
        'The host marks it **On the way**, then **Delivered**.',
        'Hosts **Post update** for things like breakfast times. Every guest gets a notification, and **Seen by** shows who has read it.',
      ] },
      { type: 'sub', text: 'Signs, the web and leaving' },
      { type: 'bullets', items: [
        'The **printable sign** is an A4 page with the QR and code. You can show the Wi-Fi name on it; the password stays in the app.',
        'Guests without the app can join from the invite link in a browser and still see the Wi-Fi, address and house notes.',
        'A guest who leaves loses access to the details. When the host ends the Stayover, every guest does.',
      ] },
    ],
  },
  {
    id: 'moments',
    title: 'Moments',
    chip: 'Moments',
    summary: 'Photos and videos for your friends.',
    icon: 'camera-outline',
    blocks: [
      { type: 'p', text: 'Swipe left on Home to open Moments. Take a photo, or choose a photo or video (up to 30 seconds), add a caption and choose who sees it.' },
      { type: 'sub', text: 'Who sees it' },
      { type: 'bullets', items: [
        '**Everyone on drink2:** visible to everyone for 7 days.',
        '**Friends:** all your friends, a saved **circle**, or the friends you pick.',
      ] },
      { type: 'sub', text: 'Reacting and commenting' },
      { type: 'bullets', items: [
        'Send a heart, or pick any emoji.',
        'Tap the **speech bubble** to comment. Everyone who can see the moment sees its comments. Reply to a comment, tap the heart to like it, or long-press for any reaction, copy, delete or report.',
        'On your own moments, see **views and reactions**, edit the caption, save it or delete it.',
        'On other people’s, you can mute notifications, hide their moments or report one.',
      ] },
      { type: 'sub', text: 'Widget and sharing' },
      { type: 'bullets', items: [
        '**Android widget:** long-press an empty area of your home screen, choose Widgets, then drink2 and Moments.',
        '**Share to drink2:** share a photo or video from another app to drink2 to start a moment with it.',
      ] },
    ],
  },
  {
    id: 'friends',
    title: 'Friends',
    chip: 'Friends',
    summary: 'Adding friends and friend requests.',
    icon: 'people-outline',
    blocks: [
      { type: 'sub', text: 'Adding friends' },
      { type: 'p', text: 'Open **Friends** from your profile and search names or @handles, or tap **Request friend** on someone’s profile. Requests show on Home and in Friends.' },
      { type: 'sub', text: 'Friend requests' },
      { type: 'p', text: 'In Settings you can turn off friend requests.' },
    ],
  },
  {
    id: 'settings',
    title: 'Notifications and settings',
    chip: 'Settings',
    summary: 'What you hear about, privacy and updates.',
    icon: 'notifications-outline',
    blocks: [
      { type: 'p', text: 'Open settings with the cog on your profile. Turn on **Push notifications**, then pick what you want to hear about:' },
      { type: 'pairs', rows: [
        ['Event invitations', 'Added to an event or invited to the bar.'],
        ['Your drink delivered', 'Delivered or ready for collection.'],
        ['Someone ordered a drink', 'When you’re hosting or working the bar.'],
        ['Order nudges', 'Someone waiting nudges the bar.'],
        ['Event ended', 'An event you’re in ends.'],
        ['Important updates', 'Stock, limited drinks, event changes and access decisions.'],
        ['Price drops', 'Opt-in alerts for drinks on your watchlist.'],
      ] },
      { type: 'p', text: 'Moments and Stayover announcements notify you too. Moments has its own switches for new moments, and for reactions and comments.' },
      { type: 'sub', text: 'Other settings' },
      { type: 'bullets', items: [
        '**Runner mode by default** and **Confirm orders** (review before sending a drink).',
        '**Instant page entrances** if you’d rather skip animations.',
        '**App sound effects** and the **notification bell**.',
        'Message privacy and friend requests.',
      ] },
      { type: 'p', text: 'Remember to tap **Save settings**.' },
      { type: 'sub', text: 'App updates' },
      { type: 'p', text: 'When a new version is out, a banner appears on Home. If an update is required, drink2 asks you to update before carrying on.' },
    ],
  },
  {
    id: 'tips',
    title: 'Tips and things to know',
    chip: 'Tips',
    summary: 'Small things that make the night smoother.',
    icon: 'bulb-outline',
    blocks: [
      { type: 'bullets', items: [
        'Print the **sign** and stick it on the bar, so guests can join without finding you.',
        'Save your bar as a **stock preset** after a good night. Next time it’s one tap.',
        'Turn on **Confirm orders** if you tend to tap too quickly.',
        'Use **Bring it to me** only if the bar is delivering. If you’re heading over anyway, choose pick up.',
        'Pull down on most screens to refresh.',
        'Hosts can hold a person in **Who is here** to remove them. Their pending drinks are cancelled, and they can ask to come back.',
        'Got an idea? Tap **Feature request** at the bottom of your profile.',
      ] },
    ],
  },
];

export const GUIDE_FAQ: GuideFaq[] = [
  { q: 'Why can’t I order coffee?', a: 'Coffee only appears when the bar has stocked it. Ask a host or bartender to add espresso beans and a milk in Stock, or to turn on Let guests order anything.' },
  { q: 'How do I become a bartender?', a: 'Scan a bartender QR code, or tap yourself in Who is here, choose Change role and pick Bartender. A host approves the request. If you were on the bar team before, you go straight back.' },
  { q: 'How do I get verified?', a: 'Go to more than five events and have at least one friend. The blue tick appears automatically.' },
  { q: 'Where did my order go?', a: 'Check the event’s Overview: it shows your drink while it’s being made. If it’s gone, it may have been delivered or marked ready (look for the notification), or cancelled. A drink is also cancelled if you’re removed from the event.' },
  { q: 'How do I leave an event?', a: 'Open the event and tap Leave event at the bottom of the Overview. You can rejoin with the code or QR while it’s still running.' },
  { q: 'Why is a drink marked out of stock?', a: 'The bar has run out or switched it off. Try another drink, or ask the bar to restock it.' },
  { q: 'Can I be in a Stayover and a party at the same time?', a: 'Yes. A Stayover sits alongside a party, so both show on Home.' },
  { q: 'Who can see my events?', a: 'Public events can show their title and date on your profile. Private events only show as “Private event”. Joining always needs an invitation, and Stayovers are always private.' },
  { q: 'How do I reach Elite?', a: 'Pour 1,000 drinks, or be awarded it. The Elite badge then shows on your profile.' },
  { q: 'Can people join without the app?', a: 'Yes. Invite links open in a browser at drink2.co, so guests can join from there.' },
  { q: 'I joined as a guest. How do I keep my account?', a: 'Create an account when drink2 offers it, so your profile, drink history and friends are saved. Logging out of a guest account ends it for good.' },
  { q: 'Can I stop strangers messaging me?', a: 'Yes. In Settings, set Anyone can message me to Only friends or Off.' },
];
