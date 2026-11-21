import { readBank } from './partyBanks';

export const mindmeldPrompts = readBank(`
[Food associations]
A fruit people put in a lunchbox
A vegetable people put in soup
A topping for a plain pizza
A flavour of birthday cake
A filling for a picnic sandwich
A food you would take camping
A snack for a long car journey
A food people eat with chopsticks
A food that is better when it is crispy
A food you would share at a cinema
A drink you would order with breakfast
A dessert you might share
A food that comes in a jar
A food you would serve at a barbecue
A food you would bring to a shared lunch
A thing to put on toast
A food that reminds you of summer
A food that reminds you of winter
A food you can make with eggs
A food people eat when they are in a hurry
A food that is difficult to eat neatly
A food you would order at a café
A kind of soup
A type of cheese
A shape of pasta
A flavour of ice cream
A condiment you would put on chips
A food with a strong smell
A food you would eat straight from the fridge
A food you would bake for a friend
A food you would pack for a hike
A food that is usually cut into slices
A food that is usually served in a bowl
A food you would buy at a market
A food you would eat after swimming
A food you would choose for a celebration
A drink you would serve in a jug
A food you would offer an unexpected guest
A food you would make on a rainy afternoon
A thing you would order from room service
[Places & journeys]
A place to meet a friend
A place where people need to be quiet
A place where people usually queue
A place you might visit on a school trip
A place to take someone visiting your town
A place you might stop on a road trip
A place to spend a rainy afternoon
A place you would visit for the view
A place you might see a uniform
A place you might see a fountain
A place you might need a ticket
A place where people sit and wait
A place where you might lose track of time
A place you might buy a souvenir
A place to go when you have a free hour
A place to find a good book
A place to celebrate something
A place that smells distinctive
A place to watch a sunset
A place to take a group photo
A city people visit for food
A city people visit for history
A country people visit for beaches
A country people visit for mountains
A famous landmark
A type of public transport
A thing you would pack first for a holiday
A thing people forget to pack
A thing you would buy at an airport
A thing you might see from a train window
A thing you would check before a journey
A thing you might ask at hotel reception
A thing you would photograph on a walk
A thing you might find at a campsite
A thing you might buy at a service station
A thing you would keep in a travel wallet
A thing you would take on a flight
A thing you would bring home from a trip
A thing you might see on a harbour
A thing you might see beside a motorway
[Home & objects]
A thing on a bedside table
A thing beside a front door
A thing on a kitchen bench
A thing in a desk drawer
A thing under a sofa
A thing on a bookshelf
A thing in a garden shed
A thing in a bathroom cabinet
A thing in a kitchen drawer
A thing in a hallway cupboard
A thing you hang on a wall
A thing you keep in a box
A thing you fold before putting away
A thing you put in a vase
A thing you keep for sentimental reasons
A thing you might buy second-hand
A thing you might borrow from a neighbour
A thing you might lend to a friend
A thing you might mend instead of replacing
A thing you might forget to switch off
A thing that makes a home feel cosy
A thing that makes a room brighter
A thing that makes a room quieter
A thing you would rescue from a clear-out
A thing people collect
A thing people frame
A thing people put their name on
A thing people keep a spare of
A thing people lose regularly
A thing people keep in the car
A thing with a handle
A thing with a lid
A thing with wheels
A thing with a strap
A thing with a lock
A thing with a mirror
A thing with a zip
A thing with a button
A thing with a plug
A thing with a battery
[Animals & nature]
An animal you might see on a farm
An animal you might see at night
An animal you might see near a river
An animal you might see in a garden
An animal you might see at the beach
An animal with stripes
An animal with spots
An animal with a shell
An animal with horns
An animal with big ears
An animal that makes a loud noise
An animal that moves slowly
An animal that climbs trees
An animal that digs
An animal that lives in a group
A bird you would recognise by its sound
A bird you might see near water
An insect you might find indoors
An insect people generally like
An animal you would choose as a team mascot
A flower you would give someone
A tree you would recognise
A thing you might see in a forest
A thing you might see in a rock pool
A thing you might see in a pond
A thing you might hear in a garden
A thing you might hear at the beach
A thing you might smell after rain
A thing that changes with the seasons
A thing people grow at home
A thing you would take to the beach
A thing you would take on a picnic
A thing you would take on a hike
A thing you would take camping
A thing you would use to stay dry outdoors
A thing you would use to stay warm outdoors
A thing you would use to make shade
A thing you might see in the sky at night
A thing you might see at sunrise
A thing that reminds you of spring
[People & gatherings]
A thing to bring a host
A thing to write in a birthday card
A thing to do at a housewarming
A thing to serve at a party
A thing to play at a games night
A thing to wear to a costume party
A thing to do at a family reunion
A thing to ask someone you have just met
A thing to put on a party playlist
A thing to do when everyone arrives early
A thing that makes a good first impression
A thing that makes a good thank-you gift
A thing that makes a gathering easier
A thing that makes people laugh unexpectedly
A thing that makes a group go quiet
A thing people do before a group photo
A thing people do when they cannot remember a name
A thing people say when arriving late
A thing people say when saying goodbye
A thing people say when a plan changes
A reason to call a friend
A reason to send a card
A reason to make a toast
A reason to take a day off
A reason to bring a spare bag
A reason to leave home early
A reason to check the weather
A reason to set a reminder
A reason to take a photograph
A reason to learn a new skill
A small thing that makes a day better
A small thing people appreciate
A small thing people often forget
A small thing worth celebrating
A small thing worth keeping
A good activity for two friends
A good activity for a large group
A good activity for a rainy evening
A good activity for a sunny afternoon
A good activity for people who have just met
[Music & stories]
An instrument in a rock band
An instrument in an orchestra
An instrument you could carry in a backpack
An instrument you hit
An instrument you blow into
A type of music for a road trip
A type of music for cooking
A type of music for a quiet evening
A type of music for a celebration
A type of music for a film chase scene
A thing you might see on a stage
A thing you might find backstage
A thing you might see at a concert
A thing you might buy at a festival
A thing you might hear before a performance starts
A thing you might eat at the cinema
A thing you might see in a cinema foyer
A thing you might see in a mystery story
A thing you might see in a fairy tale
A thing you might see in a science-fiction story
A character who might wear a cape
A character who might carry a map
A character who might have a secret identity
A character who might live in a tower
A character who might travel through time
A setting for an adventure story
A setting for a comedy
A setting for a mystery
A setting for a ghost story
A setting for a family film
A thing a detective might notice
A thing a wizard might own
A thing a pirate might carry
A thing an astronaut might need
A thing a superhero might use
A thing you might find in a treasure chest
A thing you might find in a castle
A thing you might find in a spaceship
A thing you might find in a secret room
A thing you might find on a desert island
[Sports & play]
A sport played with a ball
A sport played with a racket
A sport played in water
A sport played on snow
A sport played indoors
A sport played in a team
A sport involving wheels
A sport involving a target
A sport you might watch at a stadium
A sport you might try on holiday
A thing you might find in a gym
A thing you might find at a swimming pool
A thing you might find at a bowling alley
A thing you might find at a golf course
A thing you might find at a skatepark
A thing a referee might carry
A thing a coach might say
A thing a player might do before a match
A thing a crowd might shout
A thing a team might do after winning
A board game people know
A card game people know
A game that needs no equipment
A game you might play outside
A game you might play on a journey
A thing you might act out in charades
A thing you might draw in a guessing game
A thing you might put in a quiz
A thing you might find in a board-game box
A thing you might use to keep score
A way to decide who goes first
A way to celebrate a point
A way to encourage a teammate
A way to make a game more difficult
A way to make a game easier to join
A thing you might win at a fair
A thing you might do at a playground
A thing you might do on a trampoline
A thing you might do at a sports day
A thing you might do at an adventure park
[Work & skills]
A job involving animals
A job involving food
A job involving travel
A job involving music
A job involving drawing
A job involving tools
A job involving numbers
A job involving a uniform
A job involving being outdoors
A job involving helping people
A thing you might find in an office
A thing you might find in a classroom
A thing you might find in a workshop
A thing you might find in a library
A thing you might find in a studio
A thing you might find in a laboratory
A thing you might find at a florist
A thing you might find at a hairdresser
A thing you might find at a repair shop
A thing you might find at a building site
A skill you could learn in a weekend
A skill you could teach a friend
A skill useful on a group trip
A skill useful when hosting
A skill useful when camping
A skill you might practise quietly
A skill you might demonstrate at a talent show
A skill that needs patience
A skill that needs good timing
A skill that needs a steady hand
A tool you might use to make something
A tool you might use to repair something
A tool you might use to measure something
A tool you might use to cut something
A tool you might use to fasten something
A material you might use for a craft project
A material you might recycle
A material you might find in a workshop
A material you might use to wrap a gift
A material you might use to make a costume
[Instant associations]
Something blue
Something green
Something yellow
Something orange
Something purple
Something white
Something black
Something silver
Something gold
Something transparent
Something soft
Something rough
Something smooth
Something shiny
Something sticky
Something stretchy
Something round
Something square
Something triangular
Something spiral-shaped
Something that bounces
Something that spins
Something that swings
Something that rolls
Something that floats
Something that melts
Something that freezes
Something that grows
Something that folds
Something that clicks
Something you would describe as cosy
Something you would describe as peaceful
Something you would describe as dramatic
Something you would describe as practical
Something you would describe as old-fashioned
Something you would describe as luxurious
Something you would describe as delicate
Something you would describe as noisy
Something you would describe as colourful
Something you would describe as surprising
[Imagine together]
A name for a friendly robot
A name for a new café
A name for a small boat
A name for a pet dragon
A name for a secret club
A thing you would put in a time capsule
A thing you would take to the moon
A thing you would show a visitor from another planet
A thing you would ask a talking dog
A thing you would teach a friendly robot
A thing you would put in a tiny museum
A thing you would invent for a rainy day
A thing you would build with unlimited cardboard
A thing you would add to your perfect park
A thing you would add to your perfect library
A thing you would bring to a rooftop picnic
A thing you would put in a secret room
A thing you would keep in a treasure chest
A thing you would take on a very slow adventure
A thing you would leave for your future self
A place you would hide a small treasure
A place you would build a treehouse
A place you would like to see from above
A place you would like to visit at night
A place you would choose for a surprise celebration
A job you would give a very helpful robot
A job you would try for one day
A job you would give a talking cat
A job you would give a friendly giant
A job you would give a time traveller
A sound that would make a good doorbell
A smell that would make a good candle
A colour that would make a good team name
A food that would make a good nickname
An animal that would make a good sports mascot
A thing that belongs on a fictional flag
A thing that belongs in a storybook shop
A thing that belongs at a very unusual party
A thing that belongs in a dream garden
A thing that belongs in the group’s imaginary holiday home
`);
