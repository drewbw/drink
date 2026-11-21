import { readBank } from './partyBanks';

// Short, specific situations with a story or a real choice behind them.
export const likelySocial = readBank(`
[The receipts]
send “wrong chat” when it was absolutely the right chat
delete a message and make everyone ten times more suspicious
say “I’m over it” with a screenshot folder that says otherwise
have a private story that contradicts their public story
remember the exact date someone left them on read
accidentally like a photo from several years ago
claim they never check who viewed their story and know the full list
have a contact saved under a name nobody here would recognise
be exposed by their own screen-time report
send a screenshot to the person in the screenshot
[The night out]
announce they are leaving and still be there an hour later
turn a five-minute food stop into the main event
get into an argument with the playlist
vanish for twenty minutes and return with a new best friend
start a chant nobody else joins
end up holding everyone's coats while insisting they are having fun
become the photographer and appear in none of the photos
call the group boring and then be the first person asleep
order for the whole table without asking a single person
leave with a completely different group from the one they arrived with
[The allegations]
say “be honest” and then punish the honesty
say “no offence” immediately before a very personal observation
ask for advice when they have already done the thing
claim something was a joke only after it goes badly
make everyone swear to secrecy about a story everyone already knows
turn a group vote into a campaign against them
say they hate attention while checking whether everyone is watching
give a brutally accurate impression of someone in this room
accuse the imposter with maximum confidence and zero evidence
claim they could win a reality show and be eliminated first
[Unsupervised]
arrive with a plus-one they met on the way
turn a free trial into a financial problem
buy tickets first and ask who is coming afterwards
lose their own argument by talking for too long
start a rivalry the other person does not know about
agree to host and immediately regret giving out the address
make a dramatic exit and return because they forgot their phone
start a voice note with “quick one” and send a podcast
be caught checking their reflection during an emotional conversation
make a decision purely because someone said they would never do it
`);

export const neverSocial = readBank(`
[Digital evidence]
deleted a message and pretended it was a typo
typed a reply in my notes before sending it
checked whether one specific person had watched my story
used airplane mode to avoid a conversation
muted someone and kept checking their posts anyway
sent a message just to see how quickly someone would reply
pretended an accidental like was completely intentional
reopened a chat several times without sending anything
posted something mainly so one person would see it
shown a friend a chat and hidden the messages above it
[Save face]
said I had just arrived when I had been waiting ages
pretended to understand an inside joke
made up a reason I could not stay instead of saying I wanted to leave
blamed autocorrect for something I meant to type
pretended I had heard a song before
said “same” to something that was not remotely true for me
pretended to be on a call to avoid someone
claimed I was joking because nobody laughed
let someone retell my story incorrectly because correcting it felt worse
pretended a purchase was cheaper than it actually was
[After the group photo]
approved a group photo only because I looked good in it
asked someone to take a candid photo of me
retaken a photo so many times the moment was no longer happening
cropped someone out of a photo before posting it
deleted a post because it got less attention than I expected
rehearsed a casual entrance before walking into a room
changed an outfit after finding out who else was coming
pretended to be busy while deciding whether to accept an invitation
asked who was going before deciding whether I was free
stayed at an event because I wanted to see what happened next
[Own your decisions]
given advice I was actively ignoring in my own life
sent a risky message and immediately put my phone face down
used a group chat as a jury for a personal disagreement
started an argument and then realised I had misread the message
rehearsed winning an argument that never actually happened
apologised with an explanation that made everything worse
kept a conversation going just because I liked the attention
said “I don’t care” and then checked for updates
turned down plans and then felt offended nobody asked again
made a terrible decision because I wanted to prove a point
`);

export const ratherSocial = readBank(`
[Your phone is evidence]
Let the group read your last five sent messages | Let the group see your last five searches
Accidentally send a screenshot to its subject | Accidentally play a private voice note through a speaker
Have every deleted message come back for a day | Have every unsent draft send itself tomorrow
Let your closest friend choose your next profile photo | Let them write your next public caption
Have your notes app read aloud | Have your screen-time report read aloud
Lose your entire camera roll | Lose every saved contact
Have no read receipts anywhere | Know exactly who has muted you
Always send voice notes | Always receive replies as voice notes
Have your phone narrate every notification | Have it announce every app you open
Let the group see your oldest selfie | Let the group see your oldest public post
[The group chat]
Have to defend every bad take you have sent | Have to explain every message you have deleted
Be the only person planning every outing | Never get a say in the plans
Be left on read by everyone | Get twenty replies saying only “interesting”
Have everyone always arrive early | Have everyone always stay too late
Be responsible for every group booking | Be responsible for splitting every bill
Know every secret in the group | Know what everyone says about you when you leave
Get a brutally honest nickname | Give everyone else a brutally honest nickname
Let the group choose your outfit for a week | Let them choose your music for a year
Be the person who always takes the photos | Be the person who is always tagged in the worst one
Have your friends agree with every idea | Have them challenge every idea
[No clean exit]
Give a speech with no preparation | Take questions after a speech you did not write
Forget a close friend's birthday | Remember the wrong date and insist you are right
Wave back at someone who was not waving at you | Ignore someone who was definitely waving at you
Tell a joke and have nobody laugh | Tell a true story and have nobody believe you
Be caught practising a conversation | Be caught practising your laugh
Have your most confident wrong answer replayed | Have your worst attempt at flirting replayed
Wear the wrong dress code to every event | Always mistake someone else for the host
Be first on an empty dance floor | Be the last person still dancing
Accidentally call someone by the wrong name | Realise they have been using the wrong name for you for months
Walk into the wrong party and explain yourself | Stay for an hour and hope nobody asks
[Dating plot twists]
Have your friends write your dating profile | Have them choose who you go on a first date with
Date someone with the same name as you | Date someone with the same name as your best friend
Have a first date watch your family group chat | Have your family watch the first ten minutes of the date
Get an honest review after every date | Have to give an honest review after every date
Meet someone's entire family on the first date | Meet all their closest friends on the first date
Be told immediately when someone loses interest | Always know exactly why they lost interest
Accidentally send a date your post-date debrief | Accidentally send them the pre-date pep talk
Have perfect first-date conversation and no second date | Have an awkward first date that turns into a great relationship
Have your friends know all your crushes | Have all your crushes know you liked them
Have to introduce your date to everyone in this room | Have everyone in this room choose a question for your date
[Pick your problem]
Be famous for something you did badly | Be brilliant at something nobody cares about
Always know when someone is lying | Always know when someone is bored
Have incredible confidence with terrible timing | Have perfect timing with terrible confidence
Win every argument but lose every bet | Win every bet but lose every argument
Be everyone's first call in a crisis | Be everyone's first invitation to a party
Get a warning before every embarrassing moment | Get one chance to erase an embarrassing moment each year
Be able to leave any conversation instantly | Be able to restart any conversation once
Have strangers think you are famous | Have strangers think they went to school with you
Be incredibly charming in person | Be incredibly funny in every message
Know what people think of your outfit | Know what they think of your advice
[Plans that escalate]
Take a holiday with the worst planner here | Let the most chaotic person here plan the whole holiday
Share a room with someone who snores | Share a room with someone who sets six alarms
Miss the flight but keep your luggage | Make the flight but lose your luggage for the whole trip
Have unlimited money for one weekend | Have all your closest friends free for one month
Go to a dream concert alone | Go to a terrible concert with all your friends
Host every party for a year | Clean up after every party for a year
Have the perfect night and no photos | Have average plans and incredible photos
Have every outing planned to the minute | Let a different stranger choose the next stop
Be stranded with the funniest person here | Be stranded with the most practical person here
Always be the first person ready | Always be the person everyone is waiting for
[Be honest]
Receive a sincere apology with no explanation | Receive the full explanation with no apology
Know who secretly admires you | Know who secretly competes with you
Find out a friend hates your favourite thing | Find out you have been pretending to like their favourite thing for years
Be respected by people who do not like you | Be liked by people who do not take you seriously
Have one friend who always tells the truth | Have a group who always make you feel better
Be remembered for the best thing you did | Be forgiven for the worst thing you said
Know exactly how you come across | Be able to stop caring how you come across
Have to accept every compliment | Have to believe every piece of constructive criticism
Hear the honest reason you were not invited | Never find out there was an event
Be forced to finish every story you start | Have to admit every time you exaggerate
[Your reputation]
Have your childhood best friend describe you | Have your most recent flatmate describe you
Be known for being chaotic but dependable | Be known for being organised but unpredictable
Have an incredible entrance and an awkward exit | Have an awkward entrance and an incredible exit
Have your funniest moment filmed badly | Have your most embarrassing moment filmed perfectly
Have your friends nominate your biggest red flag | Have your family nominate your most annoying habit
Get a trophy for your worst habit | Get a documentary about your most pointless argument
Have a laugh everyone recognises | Have a walk everyone can imitate
Be the subject of an accurate rumour | Be the subject of a flattering rumour that is false
Have every excuse you use rated out of ten | Have every joke you make fact-checked
Have one legendary story everyone tells | Have ten great stories nobody believes
`);

export const quickfireSocial = readBank(`
[Unconvincing excuses]
excuses for leaving a party early
reasons someone claims their camera is broken
excuses for replying two days late
reasons someone says they cannot join the group photo
excuses for being late that nobody believes
ways to avoid committing to weekend plans
things people blame on autocorrect
reasons someone suddenly needs to end a call
excuses for knowing too much about someone online
things someone says after sending a message to the wrong chat
[Group chat archaeology]
messages that make a group chat go silent
messages that immediately need a screenshot
ways to say no without actually saying no
things a group chat needs a poll to decide
messages that mean someone wants gossip
reasons a group chat changes its name
things people say before an extremely long voice note
messages that sound rude without an emoji
signs a group plan is never happening
things you should check before sharing a screenshot
[A night out]
sentences that mean the night is about to get expensive
things people lose at a party
things you hear in a queue for food
reasons a group changes venue
signs the host wants everyone to leave
things people argue about while ordering takeaway
ways someone tries to take over the playlist
things people say when their favourite song starts
reasons someone disappears from the group for twenty minutes
things you promise at the end of a great night
[Suspicious behaviour]
things people do when pretending they are not checking their phone
signs someone is making up a story
things people say when caught in a tiny lie
signs someone has rehearsed an apology
things people do when pretending they know a song
ways people pretend to recognise someone
signs someone wants you to ask what happened
things people do when pretending not to be competitive
signs someone is losing an argument
things someone says before giving unsolicited advice
[Social survival]
ways to escape an awkward conversation
things you do when you forget someone's name
ways to recover after nobody laughs at your joke
things you say after arriving in the wrong room
ways to pretend you understood an explanation
things you check before a first date
things you should not say in a wedding speech
topics that can split a perfectly good dinner table
things you do when you spot someone you are avoiding
ways to buy time before answering a difficult question
[Bad ideas with confidence]
things that sound fun until someone actually books them
purchases people describe as an investment
sentences that start an unnecessary competition
things someone says before ignoring good advice
things you should never volunteer the group for
things people claim they could do with no training
decisions you should not make in a group chat poll
things people dramatically quit and immediately return to
things someone says before a plan gets much bigger
reasons someone decides they need a completely new hobby
[The tiny disasters]
things that ruin a supposedly candid photo
things you realise just after pressing send
things that can go wrong while splitting a bill
things people forget when hosting
reasons a simple group booking becomes complicated
things you can accidentally reveal while sharing your screen
things that make a holiday flatmate annoying
things you discover after agreeing to help someone move
things that can go wrong during a surprise party
things you notice after a video call has already started
[Instant opinions]
things you would ban from the group chat
things that make someone a bad passenger
things that make a good party guest
things that are a strange first-date flex
things people defend way too passionately
things that are more embarrassing than they should be
things that instantly make a story suspicious
things that make a person impossible to buy presents for
things that should not need a tutorial
things you would refuse to let this group name
`);
