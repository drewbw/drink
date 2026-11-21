import type { GameCard } from './partyLibrary';

/** Each line is an edited play card. Section headings are editorial categories. */
export function readBank(source: string): GameCard[] {
  let category = 'Friends';
  const result: GameCard[] = [];
  for (const line of source.split('\n').map(value => value.trim()).filter(Boolean)) {
    if (line.startsWith('[') && line.endsWith(']')) category = line.slice(1,-1);
    else result.push({ text: line, category });
  }
  return result;
}

export const likelyExtra = readBank(`
[The group]
remember everyone’s order after hearing it once
be trusted to hold everyone’s phones during a swim
invent a game that accidentally becomes a yearly tradition
be the first to notice two friends have fallen out
know which friend to call for every kind of problem
say the quiet part out loud during a group discussion
pretend to be neutral while clearly taking a side
send a message to the group that was intended for one person
turn a minor disagreement into a formal debate
be chosen to deliver news nobody else wants to deliver
remember the exact moment two people first met
know a surprising amount about someone they have never spoken to
become friends with everyone’s parents
keep the group’s most embarrassing photo as their phone wallpaper
call a meeting about something that could have been one message
be the only person who reads the entire group chat
reply to a three-day-old message as if no time has passed
have an entire separate adventure before joining the group
be the designated emergency contact without being asked
have a nickname in another friend group nobody here knows
make someone feel welcome without making a big deal of it
remember the joke everyone else forgot
claim they are easy to buy presents for and be impossible
end a disagreement by ordering food
defend a friend in public and question them in private
notice a missing person before anyone else does
keep a perfectly ordinary event secret for dramatic effect
stay behind to help clear up without being asked
be the first person a friend tells good news
give every friend a different version of the same pep talk
[Going places]
make friends before the plane has left the runway
research every restaurant and forget to book accommodation
pack for every possible weather except the actual forecast
arrive at the airport unnecessarily early and still rush
know the route home after being somewhere once
buy a souvenir too large for their suitcase
end up leading a tour they did not book
become attached to a place after spending one afternoon there
convince everyone to get up early and then sleep in
be trusted with the passports
book a trip around one restaurant
make a friend in a queue and keep in touch for years
take the scenic route without telling the driver
want to move to every city they visit
be recognised by staff on the second day of a holiday
find a hidden entrance to an attraction by accident
plan the best day after all the original plans fall through
overestimate how much everyone wants to walk
pack a board game for a weekend away
bring three jackets and no socks
turn a petrol stop into a sightseeing stop
get everyone to the correct platform with seconds to spare
know a useful phrase in an unexpected language
have the best holiday story without leaving the country
be more excited about the hotel breakfast than the holiday
leave a detailed review of an airport sandwich
take a photo of the parking spot and still lose the car
befriend the people in the neighbouring campsite
accidentally choose a hike that is much harder than advertised
return from a holiday with a completely new hobby
[At the table]
correctly identify who ordered each dish
order something nobody understands and end up with the best meal
research the menu before accepting the invitation
ask to try everyone’s food before tasting their own
have a strong opinion about the correct way to make tea
bring a homemade sauce to a barbecue
be trusted to cook for the whole group with no notice
claim not to be hungry and finish everyone’s leftovers
know exactly which takeaway is still open
turn a simple recipe into a three-hour project
buy a kitchen gadget after watching one video
invent a sandwich that becomes a group favourite
make friends by asking for a recipe
order a mystery item based purely on confidence
take charge when the food delivery gets sent to the wrong address
remember a friend’s food preference from years ago
insist that a childhood snack still tastes the same
be disappointed that a tasting menu has small portions
bring a packed lunch to a fancy outing
judge a venue almost entirely on its chips
spend more on groceries than eating out would have cost
have an emergency biscuit in every bag
become loyal to a restaurant after one good interaction
guess the secret ingredient correctly
eat dessert first because they have made peace with their choices
be trusted to divide the last piece of cake fairly
remember the best meal of their life in unnecessary detail
start a debate about whether soup counts as a meal
over-cater for an event by a factor of three
get invited back mainly because of what they brought
[Work & study]
be promoted after politely pointing out a problem everyone ignored
have a completely unexpected previous job
make a spreadsheet for an activity that needed no spreadsheet
give the best presentation with the least preparation
become friends with someone after a difficult group project
accidentally volunteer the whole team for something
understand the assignment differently and make it work anyway
have a surprisingly impressive skill they never mention
ask the question everyone else was afraid to ask
remember everyone’s first day
have an organised desk and a chaotic desktop
give a convincing answer while quietly opening a search engine
turn up to an online meeting from an unexpected location
be trusted to negotiate something on behalf of the group
find a solution using something nobody else thought to try
start a side project that takes over their life
make a friend through a very boring task
know exactly who to ask when something breaks
accidentally leave themselves unmuted at the wrong moment
have the most unexpected subject as their area of expertise
forget their own achievement while celebrating someone else’s
take a casual competition far too seriously
make a club just because one did not already exist
change careers because of one interesting conversation
be asked to fix a printer despite having no relevant skills
make a memorable first impression without meaning to
have the most carefully worded out-of-office message
turn a five-minute task into a chance to learn everything about it
know the unofficial history of an organisation
leave a job and still get invited to its social events
[A night together]
know the song within the first second
choose a film everyone actually agrees on
start a singalong nobody expected to join
turn a quiet board game into a spectator sport
win charades with an acting technique nobody can explain
be brilliant at bluffing and terrible at keeping a straight face
keep asking for a rematch until everyone agrees
read the rules aloud and then misunderstand them
discover they are naturally good at darts
pick the perfect last song of the night
make an ordinary birthday feel like an occasion
know the name of every person working at the venue
notice that someone has quietly paid for everyone
bring a prop to a themed night that nobody can compete with
make a toast that is exactly the right length
be chosen to judge a competition and regret accepting
get a whole table invested in a stranger’s story
turn the walk between venues into the highlight of the night
say they will watch one episode and finish the series
be surprisingly calm when all the plans change
convince someone shy to join in without putting them on the spot
win a trivia question nobody expected them to know
start a collection of something they found tonight
take the most flattering group photo
be the last person still explaining the rules
improvise a costume from things in someone else’s house
leave with a new tradition and no idea who started it
ask a question that changes the whole conversation
remember a tiny detail that makes someone’s night
find a reason to celebrate on an ordinary Tuesday
[Everyday surprises]
have a backup plan for a problem nobody anticipated
recognise a familiar voice before seeing the person
be trusted to look after a complicated houseplant
fix something using an object that was not designed for it
know the exact location of a very specific item in a messy room
become emotionally invested in a stranger’s lost pet
make a surprisingly good purchase at a charity shop
buy a practical gift that becomes someone’s favourite possession
learn a new skill just to prove a minor point
be recognised by their laugh from another room
have a story for every object in their home
remember a phone number they have not used in ten years
correctly predict what someone is about to say
bring a sensible item that everyone initially makes fun of
be given a free upgrade after a friendly conversation
find the best thing at a market within five minutes
get into a niche hobby and become its unofficial ambassador
be trusted with the last piece of good news
have a surprisingly tidy collection of something extremely odd
remember an address but not the person who lives there
be interrupted by someone who recognises their dog
have an emergency outfit in the boot of their car
make friends with a neighbour through a minor misunderstanding
know which friend secretly dislikes a popular thing
win a prize they entered for someone else
turn a simple repair into a whole-room makeover
be able to tell you the weather on a memorable day years ago
find an old message that settles a long-running argument
do something thoughtful and hope nobody notices
have the most surprising answer to “what did you do this weekend?”
`);

export const neverExtra = readBank(`
[Friends & first impressions]
recognised someone from a story before meeting them
made a friend while both complaining about the same thing
had someone remember a detail I thought nobody noticed
discovered a friend had been in the same place as me years before we met
been surprised by what a friend said their first impression of me was
been the last person to understand an inside joke
accidentally created a nickname that stuck
met someone who knew a completely different version of a mutual friend
realised a friend had been quietly helping me for months
been asked to settle an argument about my own behaviour
heard a friend tell a story about me with important details missing
become friends with the person sitting next to me at an event
forgotten that I had already told someone a story
found an old photo that explained a long-running joke
introduced two friends who immediately became closer than either was to me
received a thoughtful present based on something I said once
discovered I had the same unusual habit as a friend
been surprised by how someone described me to a stranger
had an entire conversation before remembering how I knew someone
turned a misunderstanding into a running joke
agreed to help a friend before knowing what they needed
found out a friend had quietly kept something I made them
kept a promise for much longer than the other person remembered it
been thanked for advice I did not remember giving
been on both sides of the same argument at different times
had someone assume I was related to a friend
given two friends the same advice and received completely different updates
thought two people knew each other when they definitely did not
recognised someone only after hearing their laugh
learned a new side of a friend during a holiday
[Messages & technology]
typed a reply, forgotten to send it, and wondered why nobody answered
replied to a message from the notification without reading the whole thing
accidentally reacted to the wrong message
sent a voice note that was mostly background noise
been caught laughing at a message during a serious moment
discovered an old group chat was still active
used a photo as proof and accidentally proved the other person right
sent the wrong calendar date with complete confidence
written a careful message and then sent only “okay”
found a message I had misunderstood months later
been added to a group for an event I knew nothing about
realised my screen was being shared at an inconvenient moment
given someone directions to the wrong location
discovered a photo had a much better story in the background
replied to the wrong person with the correct answer
saved someone’s contact under a description and forgotten their name
received a reminder for a plan I had completely forgotten making
accidentally sent a message before finishing the sentence
used an old message to settle a disagreement
thought a bot was a real person for longer than I should have
sent a group message that caused everyone to ask the same question
spent longer choosing a reply than the conversation lasted
discovered a family member had been following my posts without telling me
kept a screenshot for years and forgotten why I took it
found a very good photo while looking for something completely unrelated
had autocorrect turn a polite message into a confusing one
left a group muted and missed the one useful message
discovered an embarrassing old username was still visible somewhere
realised I had been speaking while muted for several minutes
asked someone to resend something I could have searched for
[Travel & getting lost]
gotten off at the wrong stop and found something good
planned an entire day around a place that was closed
made a friend at an airport
followed a confident person who was also lost
packed something completely useless and forgotten something essential
recognised someone I knew in a completely unexpected place
gone somewhere because of a photo and found it looked very different
spent more time choosing accommodation than staying in it
discovered the best part of a trip by accident
arrived a day early for something
arrived a day late for something
been so early that the venue was not open
taken a route because it looked shorter on the map and regretted it
stayed an extra day because I did not want a trip to end
made a travel plan with someone I had only just met
brought home a souvenir I could not explain to anyone
been recognised by staff on a return visit years later
lost track of which city I was in for a moment
learned a useful phrase after I needed it
visited somewhere mainly because a friend would not stop recommending it
had an ordinary journey turn into a story I still tell
been rescued by a stranger’s very specific local knowledge
gotten excited about a hotel feature nobody else cared about
gone on a walk that turned into a hike
found something important in a suitcase after replacing it
visited a place with a name I had been pronouncing incorrectly
seen a familiar place from a completely new angle
been the only person in the group who knew the way back
changed all my plans because of the weather and had a better day
planned a return visit before the first visit was over
[Food & hosting]
pretended a shop-bought dish was homemade
followed a recipe perfectly and still produced something confusing
ordered what someone else had because it looked better
cooked enough for far more people than were coming
discovered I liked a food I had confidently said I hated
forgotten a dish was in the oven until someone asked about it
been asked for a recipe that was mostly guesswork
made a meal out of a series of snacks
ordered the wrong thing and decided to pretend it was intentional
eaten something without knowing what it was until afterwards
gone somewhere just because of one particular menu item
brought a dish that nobody else knew how to eat
turned a simple dinner into an accidental dinner party
discovered two people had been bringing the same thing for each other
given a restaurant a second chance because the staff were kind
kept a family recipe secret even though it was printed on a packet
been surprised that someone remembered how I take my tea
made an unnecessarily elaborate breakfast for myself
gone back to a place because of one excellent dessert
overestimated how many people one pizza would feed
underestimated how strongly people feel about food traditions
served something on the wrong kind of plate and been told about it
accidentally invented a food combination I now insist is normal
made a grocery list and bought none of the things on it
planned a whole gathering around something I wanted to cook
discovered a friend had a signature dish I had never tried
eaten somewhere because it was the only place still open and loved it
ordered a dish based on its name without reading the description
had an entire argument about the correct name for a snack
been more excited about leftovers than the original meal
[Work, study & hobbies]
been given a task because someone assumed I knew how to do it
learned something quickly just because I had already said yes
discovered a colleague had an extraordinary hobby
asked a question that accidentally started a long meeting
spent hours fixing something that needed one small adjustment
been mistaken for the organiser of an event
won something I entered as a joke
joined a club without fully understanding what it involved
become competitive about something I claimed not to care about
changed my opinion after hearing one unusually good explanation
discovered a skill I had only because somebody needed help
used knowledge from a hobby in a completely unrelated situation
been asked to demonstrate something and immediately forgotten how
had an idea that sounded bad until it actually worked
been the person who read the instructions after everything went wrong
made a presentation more entertaining by accident
been complimented on work I thought was unfinished
found a surprisingly good solution by asking someone outside the problem
kept a notebook for a hobby I never started
had a teacher or colleague remember me years later
tried a new activity only because a friend needed a partner
accidentally taught someone the wrong way to do something
made a spreadsheet for a personal activity
become interested in something after initially making fun of it
rehearsed a conversation that happened completely differently
found out I was known for a thing I did only once
had someone take my casual suggestion very seriously
agreed to a small role that grew into a large responsibility
finished something entirely out of stubbornness
been pleasantly surprised by something I was dreading
[Small adventures]
gone out for a short walk and come back hours later
made an ordinary day feel like a special occasion on purpose
helped a stranger and then run into them again
found a note from my past self
seen a photograph of myself taken by a stranger
been recognised by someone because of my pet
discovered an object in my home had a much better story than I knew
been given something valuable because someone thought I would appreciate it
kept a tradition going after forgetting how it started
learned that a story I had always believed was wrong
had a completely ordinary object become a prized possession
done something thoughtful and been found out later
planned a surprise that somehow surprised me as well
noticed a tiny detail that changed the meaning of a situation
had an unexpected visitor become the best part of a day
been invited somewhere because of a small act of kindness
found something I lost in a place I had already checked
made someone laugh at exactly the wrong moment
thought an event was formal when everyone else thought it was casual
thought an event was casual when everyone else thought it was formal
been mistaken for someone’s sibling
been convinced to try something by a person much younger than me
kept a memento from a very ordinary day
made an important decision after a very small conversation
gotten attached to an object I was supposed to return
gone to support a friend and ended up taking part
discovered I was the subject of a family story
found out two unrelated parts of my life were connected
become a regular somewhere without meaning to
had a day go so differently from the plan that it was better
`);
