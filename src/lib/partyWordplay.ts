import { readBank } from './partyBanks';

// One answer and five forbidden clues, edited together rather than assembled at runtime.
export const wordplayCards = readBank(`
[Food & drink]
Pizza|cheese,topping,slice,dough,Italian
Popcorn|cinema,corn,butter,salt,kernel
Pancake|breakfast,flat,syrup,flip,batter
Sushi|rice,fish,Japanese,roll,seaweed
Croissant|French,pastry,butter,breakfast,crescent
Spaghetti|pasta,Italian,noodle,sauce,long
Avocado|green,toast,guacamole,stone,fruit
Pineapple|tropical,spiky,yellow,fruit,pizza
Watermelon|summer,seed,pink,green,fruit
Chocolate|cocoa,sweet,brown,bar,milk
Cheesecake|dessert,cream,biscuit,slice,baked
Donut|hole,ring,sweet,icing,fried
Waffle|breakfast,grid,syrup,iron,Belgian
Pretzel|knot,salt,bread,twist,snack
Marshmallow|fluffy,white,campfire,sweet,toast
Lasagne|pasta,layer,cheese,Italian,oven
Taco|Mexican,shell,fold,tortilla,filling
Dumpling|steamed,filling,dough,basket,Chinese
Hummus|chickpea,dip,tahini,spread,garlic
Smoothie|blend,fruit,drink,thick,banana
Lemonade|lemon,drink,sour,sweet,fizzy
Cappuccino|coffee,foam,milk,cup,espresso
Milkshake|ice cream,straw,drink,thick,blend
Hot chocolate|cocoa,warm,milk,marshmallow,cup
Bubble tea|tapioca,pearl,straw,drink,milk
[Around the house]
Fridge|cold,food,kitchen,door,freezer
Toaster|bread,breakfast,pop,slice,hot
Kettle|water,boil,tea,electric,pour
Microwave|heat,kitchen,food,oven,beep
Dishwasher|plate,clean,kitchen,water,machine
Blender|smoothie,spin,blade,kitchen,mix
Vacuum|clean,dust,carpet,suction,hoover
Washing machine|clothes,spin,laundry,detergent,clean
Iron|clothes,crease,steam,hot,board
Hairdryer|wet,air,blow,bathroom,heat
Alarm clock|wake,morning,time,ring,snooze
Bookshelf|read,novel,storage,library,wood
Doormat|welcome,feet,entrance,wipe,door
Curtain|window,hang,fabric,light,close
Mirror|reflection,glass,face,look,bathroom
Pillow|sleep,bed,head,soft,cushion
Duvet|bed,warm,cover,sleep,blanket
Hanger|clothes,wardrobe,hook,coat,hang
Lampshade|light,bulb,cover,table,lamp
Doorbell|ring,visitor,press,front,chime
Remote control|television,button,channel,volume,sofa
Extension cord|plug,power,electric,cable,socket
Smoke alarm|fire,beep,ceiling,detector,battery
Bottle opener|cap,drink,metal,remove,bottle
Corkscrew|wine,cork,twist,bottle,open
[Animals]
Penguin|bird,ice,black,white,waddle
Giraffe|neck,tall,spots,Africa,zoo
Elephant|trunk,tusk,large,grey,Africa
Kangaroo|Australia,pouch,jump,tail,joey
Koala|Australia,eucalyptus,tree,sleep,bear
Sloth|slow,tree,sleep,claw,hang
Flamingo|pink,bird,leg,water,stand
Octopus|eight,sea,tentacle,ink,arm
Dolphin|ocean,swim,mammal,fin,intelligent
Shark|teeth,fin,ocean,fish,Jaws
Jellyfish|sting,sea,tentacle,clear,swim
Seahorse|ocean,fish,tail,small,horse
Crocodile|teeth,reptile,river,snap,alligator
Chameleon|colour,change,lizard,reptile,camouflage
Hedgehog|spike,small,garden,curl,prickly
Porcupine|quill,spike,prickly,rodent,sharp
Peacock|tail,feather,bird,colour,display
Owl|night,bird,hoot,wise,eyes
Woodpecker|tree,bird,beak,tap,wood
Platypus|duck,bill,Australia,egg,mammal
Raccoon|mask,bin,striped,tail,night
Otter|river,swim,mammal,water,shell
Meerkat|stand,desert,lookout,mongoose,Africa
Llama|spit,fluffy,Peru,neck,alpaca
Walrus|tusk,ice,whisker,sea,Arctic
[Going places]
Airport|plane,flight,terminal,luggage,runway
Passport|travel,country,photo,stamp,border
Suitcase|luggage,pack,wheel,travel,bag
Boarding pass|plane,ticket,gate,flight,seat
Roundabout|circle,road,traffic,drive,exit
Traffic light|red,green,amber,stop,road
Zebra crossing|pedestrian,stripe,road,walk,white
Escalator|stairs,moving,up,down,mall
Elevator|lift,floor,button,building,up
Cable car|hill,wire,transport,ride,cabin
Ferry|boat,water,passenger,island,car
Submarine|underwater,boat,periscope,navy,deep
Helicopter|rotor,fly,blade,air,rescue
Hot-air balloon|basket,sky,float,burner,flight
Skateboard|wheel,deck,skate,ramp,trick
Scooter|wheel,handlebar,ride,push,electric
Tandem bicycle|two,pedal,bike,seat,ride
Campervan|camp,road,sleep,travel,van
Motorbike|helmet,wheel,engine,ride,motorcycle
Tram|track,city,street,transport,rail
Compass|north,direction,needle,navigate,magnetic
Map|direction,road,place,find,atlas
Lighthouse|sea,beam,coast,ship,tower
Souvenir|holiday,gift,memory,travel,shop
Postcard|holiday,stamp,send,picture,message
[Play & sport]
Badminton|shuttlecock,racket,net,sport,feather
Basketball|hoop,bounce,court,ball,shoot
Volleyball|net,serve,beach,ball,team
Table tennis|paddle,net,ping,pong,ball
Tennis|racket,court,serve,Wimbledon,net
Cricket|bat,wicket,bowl,ball,innings
Rugby|scrum,try,tackle,oval,ball
Football|goal,kick,soccer,ball,pitch
Golf|club,hole,putt,green,ball
Bowling|pin,lane,strike,ball,alley
Archery|bow,arrow,target,shoot,bullseye
Fencing|sword,mask,duel,foil,sport
Gymnastics|flip,balance,beam,Olympics,mat
Skateboarding|board,ramp,wheel,trick,skate
Snowboarding|snow,slope,board,mountain,boot
Surfing|wave,board,ocean,beach,ride
Kayaking|paddle,water,boat,river,canoe
Rock climbing|wall,rope,harness,grip,height
Trampoline|bounce,jump,spring,net,garden
Skipping rope|jump,turn,exercise,skip,cord
Chess|king,queen,board,checkmate,piece
Jigsaw|puzzle,piece,picture,fit,edge
Dominoes|tile,dot,fall,chain,game
Dice|roll,number,cube,six,chance
Rubik’s cube|colour,twist,puzzle,square,solve
[Music & stage]
Guitar|string,strum,instrument,band,acoustic
Piano|key,black,white,instrument,play
Drum kit|stick,beat,cymbal,rhythm,band
Trumpet|brass,blow,instrument,jazz,horn
Saxophone|jazz,reed,blow,instrument,brass
Violin|bow,string,orchestra,instrument,fiddle
Accordion|squeeze,bellows,key,instrument,fold
Harmonica|mouth,blow,small,instrument,blues
Tambourine|shake,jingle,ring,instrument,percussion
Triangle|metal,ding,three,instrument,percussion
Microphone|sing,voice,speak,amplify,stage
Headphones|ear,music,listen,sound,wireless
Karaoke|sing,lyrics,microphone,song,screen
Concert|music,live,stage,band,ticket
Orchestra|conductor,classical,instrument,music,violin
Conductor|baton,orchestra,lead,music,wave
DJ|mix,deck,track,music,club
Disco ball|mirror,spin,dance,light,ceiling
Spotlight|stage,beam,light,performer,focus
Magician|trick,magic,hat,rabbit,illusion
Ventriloquist|puppet,voice,dummy,mouth,talk
Mime|silent,act,white,gesture,performer
Juggler|throw,catch,ball,circus,air
Acrobat|flip,circus,balance,performer,trapeze
Standing ovation|clap,audience,applause,feet,performance
[Nature & outdoors]
Rainbow|colour,rain,sky,arc,seven
Thunderstorm|lightning,rain,cloud,loud,weather
Snowflake|ice,winter,white,crystal,fall
Icicle|ice,hang,cold,drip,frozen
Waterfall|river,drop,water,cliff,cascade
Volcano|lava,erupt,mountain,hot,ash
Earthquake|shake,ground,fault,tremor,seismic
Glacier|ice,slow,mountain,melt,frozen
Desert|sand,dry,hot,cactus,dune
Rainforest|jungle,tree,tropical,wet,canopy
Coral reef|ocean,fish,colour,sea,underwater
Tide pool|rock,sea,shore,water,crab
Sandcastle|beach,bucket,sand,build,moat
Seashell|beach,spiral,sea,listen,shore
Pinecone|tree,seed,forest,cone,pine
Acorn|oak,seed,nut,tree,squirrel
Dandelion|yellow,weed,seed,blow,flower
Sunflower|yellow,tall,seed,flower,sun
Cactus|spike,desert,plant,dry,prickly
Mushroom|fungus,cap,forest,toadstool,stem
Firefly|glow,insect,night,light,bug
Butterfly|wing,caterpillar,insect,colour,cocoon
Dragonfly|wing,insect,pond,hover,long
Beehive|honey,bee,queen,colony,wax
Bird nest|egg,tree,twig,chick,home
[Jobs & people]
Astronaut|space,rocket,moon,helmet,NASA
Firefighter|fire,hose,ladder,rescue,engine
Lifeguard|pool,beach,rescue,swim,water
Paramedic|ambulance,emergency,medical,patient,help
Dentist|teeth,drill,mouth,chair,checkup
Vet|animal,pet,doctor,clinic,sick
Chef|cook,kitchen,food,restaurant,hat
Baker|bread,oven,dough,cake,flour
Barista|coffee,cafe,espresso,milk,cup
Florist|flower,bouquet,shop,arrange,stem
Architect|building,design,plan,house,draw
Plumber|pipe,water,leak,tap,drain
Electrician|wire,power,socket,electric,light
Carpenter|wood,build,saw,nail,hammer
Mechanic|car,engine,repair,garage,tool
Librarian|book,library,quiet,shelf,borrow
Photographer|camera,picture,photo,lens,shoot
Journalist|news,report,interview,story,newspaper
Translator|language,meaning,word,interpret,speak
Referee|whistle,sport,rule,match,foul
Tour guide|travel,group,show,place,visit
Pilot|plane,fly,cockpit,flight,air
Sculptor|art,statue,carve,stone,clay
Potter|clay,wheel,ceramic,bowl,kiln
Beekeeper|bee,honey,hive,suit,smoke
[Things you carry]
Umbrella|rain,wet,handle,canopy,open
Sunglasses|eye,sun,shade,lens,wear
Backpack|bag,shoulder,school,carry,strap
Wallet|money,card,pocket,cash,purse
Keyring|key,metal,ring,door,chain
Water bottle|drink,refill,liquid,cap,thirst
Lunchbox|food,school,container,lunch,pack
Thermos|hot,drink,flask,insulated,cup
Notebook|paper,write,page,pen,notes
Highlighter|colour,pen,mark,bright,text
Stapler|paper,metal,attach,office,staple
Paperclip|paper,wire,hold,office,clip
Sticky note|yellow,reminder,paper,stick,Post-it
Calculator|number,maths,button,add,sum
Torch|light,dark,battery,beam,flashlight
Binoculars|look,lens,distance,bird,two
Magnifying glass|bigger,lens,small,detective,look
Camera|photo,picture,lens,shutter,shoot
Tripod|three,leg,camera,stand,steady
Power bank|battery,phone,charge,portable,USB
Earbuds|ear,music,wireless,listen,sound
Lip balm|lip,dry,moisturise,stick,mouth
Sunscreen|sun,skin,protect,SPF,burn
Plaster|cut,bandage,stick,wound,cover
Swiss army knife|tool,blade,fold,red,pocket
[Big ideas & little moments]
Déjà vu|before,again,feeling,remember,familiar
Coincidence|chance,same,unexpected,happen,luck
Daydream|imagine,awake,thought,mind,dream
Hiccup|diaphragm,sound,breath,stop,water
Brain freeze|cold,ice cream,head,pain,fast
Goosebumps|skin,cold,bump,scared,shiver
Stage fright|audience,nervous,perform,fear,stage
Jet lag|time,zone,flight,tired,travel
Homesick|miss,home,away,family,feeling
Nostalgia|past,memory,old,remember,feeling
Surprise party|birthday,secret,celebrate,unexpected,friends
Lucky dip|random,prize,bag,pick,chance
Treasure hunt|clue,find,hidden,map,prize
Secret handshake|greeting,hand,friend,private,shake
Inside joke|funny,group,understand,laugh,private
Photobomb|photo,background,picture,appear,ruin
Selfie|photo,phone,face,camera,yourself
Time capsule|future,bury,box,memory,open
Bucket list|goal,life,wish,experience,achieve
World record|best,Guinness,fastest,achievement,beat
Standing desk|work,office,height,chair,computer
Group chat|message,friends,phone,text,conversation
Voice note|audio,message,record,speak,phone
Autocorrect|typing,phone,word,mistake,change
Screenshot|screen,image,capture,phone,save
[Places & experiences]
Aquarium|fish,tank,water,sea,visit
Planetarium|star,space,dome,sky,show
Museum|exhibit,history,art,display,visit
Art gallery|painting,exhibition,artist,wall,display
Library|book,borrow,quiet,read,shelf
Cinema|film,popcorn,screen,movie,ticket
Theatre|stage,actor,play,audience,curtain
Theme park|ride,rollercoaster,ticket,queue,fun
Rollercoaster|ride,track,loop,fast,theme park
Ferris wheel|circle,ride,high,cabin,turn
Escape room|puzzle,clue,locked,time,solve
Mini golf|putt,small,hole,club,windmill
Water park|slide,pool,splash,swim,ride
Ice rink|skate,cold,frozen,slide,ice
Bowling alley|pin,lane,ball,strike,shoe
Farmers market|produce,stall,fresh,local,vegetable
Flea market|secondhand,stall,bargain,old,shop
Food truck|van,street,meal,sell,kitchen
Rooftop|building,top,view,terrace,high
Treehouse|tree,wood,ladder,play,house
Campfire|wood,flame,camp,warm,marshmallow
Hammock|hang,sleep,tree,swing,fabric
Picnic|outdoor,blanket,basket,food,park
Road trip|car,drive,travel,journey,road
Stargazing|night,sky,star,telescope,look
[Celebrations & objects]
Birthday cake|candle,wish,bake,party,slice
Confetti|paper,throw,colour,celebrate,small
Balloon|air,inflate,pop,party,float
Piñata|hit,sweets,party,stick,hang
Gift wrap|present,paper,ribbon,cover,unwrap
Greeting card|message,birthday,paper,fold,send
Party hat|head,cone,celebrate,wear,birthday
Sparkler|spark,fire,stick,celebrate,light
Fireworks|sky,bang,colour,night,explode
Countdown|number,backward,ten,zero,launch
Trophy|win,prize,cup,award,gold
Medal|win,neck,Olympics,gold,award
Podium|winner,stand,first,second,third
Red carpet|celebrity,premiere,walk,photo,event
Photo booth|picture,camera,curtain,strip,pose
Polaroid|instant,photo,camera,print,picture
Guestbook|sign,name,message,event,visitor
Invitation|party,ask,event,come,RSVP
Name badge|label,wear,identify,name,sticker
Karaoke machine|sing,song,microphone,lyrics,music
Disco lights|dance,colour,flash,party,club
Board game|play,table,piece,dice,rule
Playing cards|deck,shuffle,suit,ace,game
Scoreboard|point,result,team,number,win
Whistle|blow,referee,sound,sport,loud
`).map(card => {
  const [text, clues] = card.text.split('|');
  return { text, category: card.category, forbidden: clues.split(',') };
});

export const charadesCards = readBank(`
[Everyday chaos]
Trying to fold a fitted sheet
Carrying every grocery bag in one trip
Looking for your phone while holding it
Opening a very stubborn jar
Walking into a spiderweb
Stepping on a toy in bare feet
Trying to catch a falling phone
Putting a duvet inside its cover
Untangling a string of fairy lights
Chasing a receipt in the wind
Getting your sleeve caught on a door handle
Trying to quietly eat a crunchy snack
Discovering your pocket has a hole
Putting on jeans straight from the dryer
Trying to take off a tight ring
Sitting on a chair that is too low
Realising your shirt is inside out
Trying to sneeze without making a sound
Balancing a full bowl of soup
Carrying a mattress up narrow stairs
Getting a shopping trolley with a broken wheel
Trying to zip an overfilled suitcase
Searching the sofa for a lost remote
Waiting for a slow computer to restart
Putting a screen protector on perfectly
[Food & kitchen]
Flipping a pancake that sticks to the pan
Eating spaghetti on a first attempt with chopsticks
Cutting an onion without crying
Tasting something much hotter than expected
Eating an ice cream before it melts
Decorating a cake very carefully
Rolling out pizza dough
Kneading a very sticky loaf of bread
Trying to peel a boiled egg neatly
Eating corn on the cob
Making popcorn that escapes the saucepan
Trying to get the last bit of sauce from a bottle
Eating a burger with too many layers
Opening a fizzy drink that has been shaken
Carrying a tray of wobbling drinks
Trying to catch toast as it pops up
Making a smoothie without the lid on
Fishing a teabag out without a spoon
Trying to eat a sandwich in strong wind
Realising you forgot to turn the oven on
Spinning pizza dough above your head
Eating something that gives you brain freeze
Making a fancy coffee with milk art
Trying to crack an egg with one hand
Finding a surprise chilli in your food
[Animals in action]
A penguin crossing slippery ice
A giraffe trying to drink from a pond
A dog hearing the word walk
A cat deciding whether to jump
A squirrel hiding a nut and forgetting where
A sloth reaching for the next branch
A flamingo balancing on one leg
An octopus trying to tie its shoelaces
A kangaroo carrying too much shopping
A peacock showing off its feathers
A dog shaking off water after a bath
A cat knocking something off a table
A hamster running on its wheel
A crab trying to walk in a straight line
A horse refusing to cross a puddle
A chicken finding something interesting
A seal balancing a ball
A monkey peeling a banana
An elephant taking a shower
A butterfly emerging from a cocoon
A frog catching a fly
A turtle retreating into its shell
A meerkat on lookout duty
A woodpecker working on a tree
A puppy learning to use stairs
[Sporting moments]
Serving at match point in tennis
Missing an easy basketball shot
Bowling a strike and celebrating too early
Trying to stay upright on ice skates
Learning to ride a unicycle
Taking a penalty kick
Swinging at a golf ball and missing
Playing table tennis against an expert
Lifting a weight that is too heavy
Doing yoga while a pet interrupts
Jumping into a swimming pool that is freezing
Trying to surf a very small wave
Scoring a winning rugby try
Playing badminton in strong wind
Finishing a marathon with wobbly legs
Trying to do a handstand
Bouncing too high on a trampoline
Attempting a skateboard trick
Rowing a boat in circles
Trying to hula hoop for the first time
Rock climbing and getting stuck
Winning a slow-motion running race
Doing a victory lap
Trying to catch a cricket ball in the sun
Learning to skip with a rope
[Travel troubles]
Running through an airport with luggage
Trying to sleep upright on a plane
Looking for your car in a huge car park
Putting up a tent in the wind
Getting caught in a sudden downpour
Reading a map upside down
Trying to take a photo of a tall building
Getting through a crowded train with a backpack
Trying to inflate a camping mattress
Missing a bus by a few seconds
Getting a passport photo taken
Trying to close an overflowing suitcase
Looking out of a foggy car window
Walking across very hot beach sand
Carrying a surfboard in strong wind
Taking a selfie at a famous landmark
Driving over a very bumpy road
Getting into a hammock for the first time
Trying to paddle a kayak in sync
Getting seasick on a small boat
Going through an airport metal detector
Searching for your luggage on the carousel
Buying a ticket from a confusing machine
Trying to climb into the top bunk
Unfolding a map that will not fold back
[Jobs for a minute]
A chef in a very busy kitchen
A conductor leading a dramatic orchestra
A dentist checking a nervous patient
A photographer organising a group photo
A lifeguard spotting someone in trouble
A mechanic listening to a strange engine noise
A florist arranging a giant bouquet
A librarian trying to keep a room quiet
A magician whose trick goes wrong
A pilot landing in strong wind
A hairdresser dealing with a wiggly customer
A teacher waiting for a class to listen
A window cleaner on a tall building
A builder measuring something twice
A barista making six coffees at once
A gardener pulling out a stubborn weed
A dog walker with too many dogs
A referee trying to calm an argument
A sculptor making a delicate statue
A beekeeper approaching a busy hive
A delivery person looking for an address
A newsreader trying not to laugh
A tour guide losing the group
A zookeeper feeding a giraffe
A personal trainer counting the last rep
[Party people]
Trying to recognise someone across a room
Pretending to understand a complicated board game
Doing karaoke to a song you barely know
Posing for a photo before anyone is ready
Trying to quietly leave a group photo
Blowing out candles that keep relighting
Unwrapping a gift with too much tape
Trying to keep a surprise party secret
Laughing so hard you cannot tell the story
Being the first person on the dance floor
Teaching someone a complicated handshake
Realising everyone is wearing the same colour
Trying to tell a story over loud music
Losing your place during a group singalong
Drawing a terrible picture in a guessing game
Trying to look natural in a candid photo
Winning a game you did not understand
Explaining the rules while nobody listens
Passing snacks across a crowded table
Trying to remember everyone’s names
Finding a friend in a crowded festival
Taking a photo with a self-timer
Playing musical chairs very competitively
Secretly moving closer to the snack table
Trying not to pop a balloon while sitting down
[At home]
Vacuuming around someone’s feet
Trying to hang a picture straight
Changing a light bulb that is too high
Building flat-pack furniture without instructions
Testing a mattress in a shop
Trying to make the bed with a cat on it
Watering a plant and spilling everywhere
Discovering a sock has gone missing in the wash
Painting a ceiling
Trying to thread a needle
Using a sewing machine for the first time
Walking around in slippers that are too big
Finding the cold side of a pillow
Trying to open a window that is stuck
Putting up a shelf that slopes
Carrying laundry piled above your head
Cleaning a window and spotting another mark
Trying to reach something behind the fridge
Taking a tiny dog for a bath
Trying to wrap a round present
Testing all the pens in a drawer
Getting tangled in a garden hose
Chasing a fly around the kitchen
Trying to keep a houseplant alive
Sitting down just as the doorbell rings
[Big imagination]
An astronaut discovering a bouncy planet
A robot learning to dance
A superhero whose cape is too long
A giant trying to use a tiny phone
A detective finding a very obvious clue
A pirate searching for buried treasure
A wizard whose spell misfires
A dinosaur trying to make its bed
A dragon trying to blow out birthday candles
A ghost trying to scare someone who cannot see it
A time traveller using an old telephone
A mermaid trying on shoes
A knight struggling to sit in armour
A talking tree trying to wave
A tiny person climbing a staircase
A superhero trying to blend into a crowd
A robot running out of battery
A pirate learning to ice skate
An invisible person trying to get attention
A wizard stuck in a revolving door
A giant playing miniature golf
A dinosaur trying to clap
A ghost learning to drive
An alien trying pizza for the first time
A fairy carrying an oversized suitcase
[Stage & screen]
Playing an extremely dramatic violin solo
Doing a slow-motion action-movie walk
Being trapped inside an invisible box
Juggling imaginary objects
Performing a magic trick with a stubborn rabbit
Walking a tightrope over a puddle
Taking a bow before the performance ends
Playing the drums with too much enthusiasm
Conducting a choir that sings out of time
Practising a dance in front of a mirror
Trying to stop a microphone from squealing
Performing an emotional movie scene
Pretending to play guitar on a tennis racket
Playing a trumpet that will not make a sound
Doing a puppet show on your own
Being a statue while someone tries to make you laugh
Learning a tap-dance routine
Pulling an endless scarf from a sleeve
Playing piano with your elbows
Being a backing dancer who forgets the routine
Auditioning for a role as a tree
Doing a dramatic weather forecast
Waving from a parade float
Accepting an award with no speech prepared
Trying to hold a very serious pose
[Tiny disasters]
An umbrella turning inside out
Your headphones getting caught on a handle
A lift stopping on every floor
A chair making a surprising noise
Your phone unlocking with the wrong finger
Dropping a coin and watching it roll away
A pen running out in the middle of a signature
Trying to catch a hat in the wind
A sneeze arriving while you hold something fragile
A shoelace coming undone halfway through a race
Your bag splitting at the checkout
Getting a paper cut from an envelope
An automatic door refusing to open
A motion sensor light switching off too soon
Trying to use a touchscreen with wet hands
A zip catching your shirt
Spilling water while reaching for a napkin
Finding a stone in your shoe
Getting a sticker stuck to your fingers
The printer eating your last sheet of paper
Losing your place in a book
Your glasses fogging up
A sock sliding down inside your shoe
The wind closing a door just before you reach it
Trying to quietly open a noisy snack packet
[Slow motion challenges]
Walking through an imaginary laser maze
Swimming through jelly
Trying to run on the moon
Carrying a very valuable invisible vase
Opening a heavy castle gate
Dodging a slow-motion snowball
Pulling a giant carrot from the ground
Climbing a ladder made of spaghetti
Walking against a very powerful wind
Trying to balance on a floating log
Being stuck to an invisible wall
Moving through a room full of sleeping cats
Walking across an imaginary rope bridge
Trying to pick up a soap bubble
Rolling an enormous snowball
Pushing an invisible shopping trolley uphill
Pulling a stubborn donkey on a lead
Walking while balancing books on your head
Carrying a tray in zero gravity
Trying to stop a very slow runaway bicycle
Wading through knee-deep marshmallow
Trying to untie an enormous knot
Building an invisible sandcastle
Tiptoeing past a sleeping dragon
Trying to fit through a very small doorway
`);
