import { readBank } from './partyBanks';

// Deliberately paired trade-offs; not random combinations of unrelated options.
export const ratherPairs = readBank(`
[Everyday trade-offs]
Always arrive ten minutes early | Never wait in a queue again
Have a perfectly organised home | Have every practical task take half as long
Remember every name you hear | Always know the right thing to say
Find anything you have lost | Never lose anything again
Have unlimited storage space | Have nothing you no longer need
Wake up refreshed after six hours | Fall asleep instantly every night
Always find a parking space | Always catch public transport without waiting
Have a self-cleaning kitchen | Have laundry sort itself
Never need to charge your phone | Never have a weak internet connection
Always get the best seat | Always get the best view
Understand every instruction first time | Explain anything clearly to anyone
Have an extra hour every morning | Have an extra hour every evening
Always remember what you went into a room for | Always find the item you are looking for
Be able to pause a conversation | Be able to replay a conversation
Have a perfect memory for places | Have a perfect memory for conversations
Be excellent at fixing things | Be excellent at making things
Never spill anything | Never break anything by accident
Always have the exact right change | Always have the exact right tool
Be comfortable in any weather | Sleep comfortably anywhere
Have a quiet home in a busy city | Have a lively home in a quiet town
Finish every task you start | Only start tasks that are worth finishing
Be able to skip any queue once a day | Be able to reserve any table once a week
Know what you need before you leave home | Always find what you need nearby
Never get a song stuck in your head | Remember every song you have liked
Have a flawless sense of direction | Have a flawless sense of timing
Always pick the best present | Always receive exactly what you need
Have everything delivered instantly | Have every shop within walking distance
Never forget an appointment | Never double-book yourself
Have an amazing memory for facts | Have an amazing memory for feelings
Always know the weather tomorrow | Always know how busy a place will be
[Friends]
Plan every group trip | Never have to make a group booking again
Be everyone’s first call for advice | Be everyone’s first call for good news
Meet your closest friends five years earlier | Relive one favourite day with them
Have every friend live on your street | Take one perfect trip together every year
Be able to introduce any two people perfectly | Always remember how everyone met
Have one friend who shares every hobby | Have a different friend for every hobby
Always choose the group’s food | Always choose the group’s music
Have a friend who tells the best stories | Have a friend who makes the best plans
Host every gathering | Organise every outing
Be known for being thoughtful | Be known for being hilarious
Be the best person to travel with | Be the best person to live with
Know what your friends first thought of you | Know their favourite memory with you
Have a weekly dinner with friends | Have a monthly adventure with friends
Keep one brilliant group tradition | Start a new tradition every year
Never miss a friend’s important event | Always have time when a friend needs you
Be the group’s best photographer | Be the group’s best cook
Make a new friend in every city | Always run into an old friend at the right time
Have an amazing shared holiday home | Have an amazing shared hobby space
Be the friend who remembers details | Be the friend who makes things happen
Have a tiny gathering every week | Have a huge gathering once a year
Get everyone to agree quickly | Help everyone enjoy the disagreement
Be good at making introductions | Be good at making people feel included
Have a friend who always has tickets | Have a friend who always knows a place
Have everyone laugh at your jokes | Have everyone take your advice seriously
Remember every shared joke | Remember every shared adventure
Have a surprise party planned for you | Plan a surprise party for someone else
Have your friends pick your next hobby | Have your friends pick your next trip
Be able to revisit your first meeting with a friend | See your next great adventure together
Have every friend know one surprising thing about you | Learn one surprising thing about every friend
Be the designated game host | Be the designated game champion
[Travel]
Get a free train ticket anywhere | Get a free flight once a year
Visit a new place every month | Return to your favourite place every month
Travel with a detailed plan | Travel with only your first night booked
Have perfect weather on every trip | Never encounter a crowd on a trip
Stay in a beautiful cabin | Stay in a beautiful city apartment
Travel light with one small bag | Bring anything you want with no baggage limits
Speak the local language everywhere | Know the best local places everywhere
Have a month in one country | Have a weekend in twelve countries
Take a long scenic train journey | Take a slow coastal road trip
Always get upgraded accommodation | Always get upgraded transport
Visit a famous place completely empty | Visit an unknown place at its best moment
Have every trip be an adventure | Have every trip be deeply relaxing
Take a holiday with no photos | Take a holiday with no plans
Wake up to a mountain view | Wake up to an ocean view
Have a personal travel guide | Have a personal travel photographer
Be able to pack instantly | Be able to unpack instantly
Discover a place before it becomes popular | Return to a place that has not changed
Have a year of short trips | Have one year-long trip
See the northern lights | See a total solar eclipse
Stay somewhere with a remarkable history | Stay somewhere with a remarkable design
Have the best food on every trip | Meet the most interesting people on every trip
Never have travel delays | Never have travel disappointments
Take friends somewhere you love | Let friends take you somewhere they love
Explore a city at sunrise | Explore a city after midnight
Have an unlimited museum pass | Have an unlimited national park pass
Learn a traditional local skill | Learn to cook a traditional local meal
Travel somewhere completely different | Travel somewhere that immediately feels like home
Have a quiet beach to yourself | Have a beautiful mountain trail to yourself
Plan a trip around music | Plan a trip around food
Have one perfect travel companion | Have a great group of travel companions
[Food]
Have a brilliant breakfast every day | Have a brilliant dinner every day
Get free coffee for life | Get free dessert for life
Cook one dish perfectly | Cook any dish reasonably well
Always try something new | Always get your favourite meal exactly right
Have a private chef once a week | Have every ingredient you need at home
Eat the best pizza in the world | Eat the best noodles in the world
Have a perfect picnic | Have a perfect barbecue
Be able to recreate any meal you taste | Always find a great restaurant nearby
Have unlimited fresh bread | Have unlimited fresh fruit
Have a kitchen twice as big | Have twice as much time to cook
Grow all your own vegetables | Make all your own bread
Have one legendary signature dish | Be able to make a great meal from leftovers
Share lots of small dishes | Have one excellent dish to yourself
Have a great meal with no view | Have an ordinary meal with an extraordinary view
Get a week of excellent takeaway | Get a weekend cooking class with friends
Have a restaurant named after you | Have a dish named after you
Have every meal be a surprise | Choose every meal a week in advance
Have the perfect sauce for everything | Have the perfect side dish for everything
Cook for two people every day | Cook for twenty people once a month
Have dessert before dinner | Have breakfast for dinner
Know every secret family recipe | Know every restaurant’s secret ingredient
Eat outdoors whenever you want | Have every meal served at the perfect temperature
Be brilliant at baking | Be brilliant at making savoury food
Try one amazing new cuisine | Perfect your favourite cuisine
Have an endless supply of good cheese | Have an endless supply of good chocolate
Always get the crispest chips | Always get the best piece of cake
Eat at a tiny local place | Eat at a famous destination restaurant
Have a perfect packed lunch | Have a perfect midnight snack
Run a food truck for a summer | Run a small café for a summer
Take a food tour with friends | Host a cooking night with friends
[Skills]
Play any instrument competently | Sing any song beautifully
Be fluent in three extra languages | Be able to draw anything you see
Be a brilliant dancer | Be a brilliant storyteller
Learn new skills twice as fast | Remember every skill you have learned
Be great at any board game | Be great at any outdoor game
Make anything from wood | Make anything from fabric
Take a great photo every time | Write a great description every time
Be able to repair any bicycle | Be able to repair any household appliance
Be a great public speaker | Be a great listener
Have a perfect musical ear | Have a perfect visual memory
Be excellent at improvising | Be excellent at preparing
Be able to identify any bird | Be able to identify any plant
Learn to surf well | Learn to ski well
Become a brilliant gardener | Become a brilliant baker
Be good at guessing | Be good at explaining
Be able to juggle almost anything | Be able to balance almost anything
Remember every route you take | Remember every recipe you make
Be able to build your own furniture | Be able to design your own clothes
Have an amazing singing voice only alone | Have an ordinary voice that makes everyone sing along
Be able to swim beautifully | Be able to climb confidently
Be the best at a very niche skill | Be good at a wide range of practical skills
Learn one difficult skill instantly | Enjoy practising every skill you try
Be able to tell a great joke | Be able to make a great speech
Be able to sketch a perfect portrait | Be able to photograph a perfect candid moment
Know the answer to any trivia question | Know the perfect question to ask
Be a great actor | Be a great director
Be able to make beautiful pottery | Be able to make beautiful jewellery
Have a talent everyone notices | Have a talent only your friends know about
Learn from any expert for a day | Teach your best skill for a day
Win a talent contest | Help a friend win a talent contest
[Time & possibilities]
Add a day to every weekend | Add a month to every summer
Relive your favourite school day | Relive your favourite holiday day
See a day from a hundred years ago | See a day a hundred years from now
Have a pause button for chores | Have a fast-forward button for waiting
Get one extra free hour daily | Get one extra free day monthly
Have a personal assistant for a year | Have a personal tutor for a year
Always have enough time to prepare | Always have enough time to relax afterwards
Visit your childhood home as it was | Visit your childhood school as it was
Watch one historic concert live | Watch one historic sporting final live
Spend a week in a favourite book | Spend a week in a favourite film
Have a map of every great place you will visit | Have a list of every great person you will meet
Keep every favourite moment clearly | Rediscover forgotten favourite moments
Have one week with no responsibilities | Have one month with half your responsibilities
Have every journey take ten minutes | Have every queue take ten seconds
Know when an ordinary day will become memorable | Be surprised every time it happens
Make any rainy day sunny | Make any busy place quiet
Borrow any skill for a day | Borrow any job for a day
Have a second chance at one competition | Have a first chance at something you never tried
Be able to send one message to your younger self | Receive one message from your older self
Take an extra holiday every year | Finish work an hour earlier every day
Remember every dream | Choose the setting of every dream
Have a season that lasts twice as long | Have every season arrive exactly on time
Always know how much time a task will take | Always know which task matters most
Revisit one ordinary day with someone you miss | Share one completely new day with them
Have the perfect timing for every surprise | Have the perfect words for every celebration
Take a spontaneous day off | Plan the perfect day off a month ahead
Have every weekend start on Thursday evening | Have every Monday start at midday
Find an extra hour for every friend | Find an extra hour for every hobby
Have your favourite tradition last forever | Find a new favourite tradition every year
Experience a familiar place for the first time again | Find a new place that feels familiar
[Home & lifestyle]
Have a reading room | Have a music room
Have a beautiful garden | Have a beautiful roof terrace
Live next to your favourite café | Live next to your favourite park
Have a home perfect for hosting | Have a home perfect for quiet time
Have enormous windows | Have extraordinary soundproofing
Live somewhere with a brilliant market | Live somewhere with a brilliant library
Have a small home in a perfect location | Have a large home a little further away
Have a hidden room | Have an incredible view
Have a fireplace | Have an outdoor kitchen
Live above a bakery | Live beside a bookshop
Have every room perfectly lit | Have every room perfectly quiet
Have a home designed around one favourite activity | Have a home that changes with your activities
Have a lovely guest room | Have a lovely hobby room
Be able to rearrange a room instantly | Be able to clean a room instantly
Have a houseboat for a year | Have a cabin in the woods for a year
Live in a converted theatre | Live in a converted train station
Have a big shared dining table | Have a big shared games table
Have a balcony full of plants | Have a kitchen full of useful gadgets
Have a perfect morning routine | Have a perfect evening routine
Live somewhere everybody knows you | Live somewhere you can always discover something new
Have a view that changes with the seasons | Have a view that looks beautiful all year
Have every neighbour be a friend | Have every friend be a neighbour
Own one beautiful handmade thing | Own several clever practical things
Have a collection worth displaying | Have a workshop worth using
Be able to make any space feel cosy | Be able to make any space feel lively
Have a great local swimming spot | Have a great local walking trail
Have a home with remarkable history | Have a home that is entirely your own design
Have guests arrive unexpectedly | Have guests announce themselves weeks ahead
Have a perfect outdoor area | Have a perfect indoor gathering space
Have fewer things you love | Have lots of things with stories
[Games & entertainment]
Win every game by one point | Lose every game but have the best time
Be amazing at charades | Be impossible to catch as the imposter
Know every song intro | Know every film ending
Have front-row seats once | Have good seats every month
Meet your favourite musician | Watch them play a tiny surprise show
Watch a brilliant film with no spoilers | Hear a brilliant album with no expectations
Have a personal cinema | Have a personal concert room
Always pick a film everyone likes | Always pick a game everyone joins
Be the quiz champion | Be the person who writes the best quiz
Watch a live recording of a favourite show | Appear briefly in a favourite show
Have every book you want available instantly | Have someone always recommend your next favourite book
Be an excellent game host | Be an excellent game partner
Get one perfect clue in every guessing game | Get one perfect bluff in every deduction game
Have a private museum tour | Have a private backstage tour
Make a short film with friends | Record a song with friends
See a favourite performer at their beginning | See them at their absolute peak
Have a great view of the stage | Have great sound from anywhere
Know the rules to every game | Be able to teach any game in one minute
Have one extraordinary performance recorded | Have every ordinary good moment remembered
Win a friendly competition unexpectedly | Help an underdog win a friendly competition
Have a favourite series get one perfect final season | Discover a new series just as good
Read a book before the film | See the film before reading the book
Play a cooperative game | Play a competitive game
Have a festival pass for a week | Have a concert ticket every month
Experience a story with a perfect ending | Experience a story you never want to end
Have a game night with unlimited time | Have a game night with unlimited snacks
Be known for your best performance | Be known for your best encouragement
Host a mystery dinner | Host a themed quiz night
Know one impossible trivia answer | Guess three ordinary answers correctly
Have a small audience that loves it | Have a big audience that is pleasantly surprised
[Good problems]
Receive too many invitations | Have too many good ideas for your own plans
Have too many favourite books | Have too many favourite songs
Be too early for everything | Be perfectly on time for everything except your own party
Have too many delicious leftovers | Have too many excellent restaurant recommendations
Have a surprise free weekend | Have a surprise extra day on holiday
Have an unexpectedly good conversation | Have an unexpectedly good adventure
Find a forgotten gift card | Find a forgotten note from a friend
Get a compliment on your taste | Get a compliment on your kindness
Have a brilliant idea during a walk | Have a brilliant idea during a conversation
Get an invitation to an unusual event | Get a recommendation for an unusual place
Discover you are good at something new | Discover a friend is good at something unexpected
Have someone remember your favourite thing | Have someone introduce you to your next favourite thing
Be given a meaningful small gift | Be taken on a thoughtful small outing
Have everything go to plan | Have the changes turn out better than the plan
Keep a beautiful photo | Keep the funny story behind a bad photo
Be surprised by a friend’s talent | Surprise a friend with your own talent
Have a free upgrade | Have an unexpected extra day
Get the last ticket | Get an unexpected invitation
Have a perfect quiet night | Have a memorable spontaneous night
Find a new favourite place nearby | Find a reason to return to an old favourite place
Have a lovely coincidence | Have a carefully planned surprise
Be recognised for something you worked hard on | Be appreciated for something you do naturally
Receive a heartfelt letter | Receive a perfectly timed phone call
Make a new tradition with old friends | Share an old tradition with new friends
Have a good story to tell | Be part of someone else’s good story
Get a second helping of your favourite meal | Get a first taste of your next favourite meal
Receive a useful tip at the right time | Remember a useful tip at the right time
Have an ordinary day become special | Make someone else’s ordinary day special
Be remembered for a great joke | Be remembered for a great question
Finish the night somewhere familiar | Finish the night somewhere you will want to return
[Ridiculous but possible]
Have every lift play your entrance song | Have every automatic door open one second too early
Always get the squeaky shopping trolley | Always get the restaurant table that wobbles
Have to narrate every sandwich you make | Have to name every houseplant you meet
Wear shoes that squeak only in quiet rooms | Have a jacket that rustles like a crisp packet
Win every game of rock paper scissors | Always pick the fastest supermarket queue
Have a personal theme tune everyone can hear | Have subtitles for everything you say
Only be able to whisper at concerts | Only be able to shout in libraries
Have a perfect memory for song lyrics | Have a perfect memory for where everyone left things
Get a standing ovation for every meal you cook | Get a medal every time you finish the washing
Have all your photos look like album covers | Have all your messages sound like movie trailers
Be followed by one very polite duck | Be greeted by every dog as an old friend
Always know when the toast will pop | Always know which avocado is perfectly ripe
Have to introduce yourself with a fun fact | Have to leave every room with a dramatic bow
Only wear clothes with tiny secret pockets | Only wear clothes that are reversible
Be the person who starts every Mexican wave | Be the person who ends every awkward silence
Have a tiny round of applause whenever you arrive | Have a small fanfare whenever you sit down
Have your laugh sound like a bicycle bell | Have your sneeze sound like a party horn
Become unbeatable at mini golf | Become unbeatable at spotting a friend in a crowd
Have a talking fridge that judges your snacks | Have a talking wardrobe that judges your outfits
Have to use a pirate voice when ordering food | Have to use a sports commentator voice when giving directions
Have a pet-sized dinosaur that loves naps | Have a dog-sized dragon that only blows bubbles
Always get the last slice of pizza | Always get the best seat in a group photo
Have every parcel arrive in an enormous box | Have every gift arrive in a tiny mystery envelope
Be able to pause a board game for a perfect snack break | Be able to rewind a conversation by ten seconds
Have an umbrella that compliments strangers | Have a backpack that cheers when you find your keys
Speak fluent pigeon | Understand what every dog is dreaming about
Have to moonwalk through every doorway | Have to do a small spin before sitting down
Always have exactly the right amount of change | Always have exactly the right container for leftovers
Have every road trip narrated by a comedian | Have every shopping trip scored by an orchestra
Own a sofa that gives excellent advice | Own a kettle that tells excellent jokes
`);
