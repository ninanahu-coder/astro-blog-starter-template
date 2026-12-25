// 由游戏数据生成 CGI 提示词：每个地点一张主视觉，每个事件一张插图。
// 统一画风写在 STYLE 里，改一处全局生效。ComfyUI（generate.mjs）和 GPT image 2（generate-gpti.mjs）共用。
import { EVENTS } from '../../../src/game/data/events.ts';
import { AREAS } from '../../../src/game/data/areas-base.ts';
import { SA_EVENTS } from '../../../src/game/data/events-sa.ts';
import { VENUE_EVENTS } from '../../../src/game/data/venue-events.ts';
import { EXPERIENCES } from '../../../src/game/data/experiences.ts';
import { PHOTO_QUESTS } from '../../../src/game/data/photo-quests.ts';
import { FESTIVALS } from '../../../src/game/data/festivals.ts';
import { VEHICLES } from '../../../src/game/data/vehicles.ts';
import { PROPERTIES } from '../../../src/game/data/properties.ts';
import { HOMES } from '../../../src/game/data/housing.ts';
import { CAREERS } from '../../../src/game/data/careers.ts';
import { COURSES } from '../../../src/game/data/courses.ts';
import { CERTS } from '../../../src/game/data/certs.ts';
import { FISH } from '../../../src/game/data/fish.ts';
import { NATURE } from '../../../src/game/data/nature.ts';
import { NPCS } from '../../../src/game/data/npcs.ts';
import { TRAIL_EVENTS } from '../../../src/game/data/trail-events.ts';
import { UI_ART, uiJobs } from './ui-art.mjs';

export const STYLE = 'cinematic CGI game key art, stylized realism, warm golden light, wide landscape shot, main subject centred in the middle band of the frame, highly detailed, no text, no lettering on signs, no logos, no watermark, no identifiable people';
export const NEGATIVE = 'text, watermark, logo, signature, lowres, blurry, deformed, extra limbs, real person likeness';

// 区域的英文名，写进提示词让画面像那个州
const REGION_EN = { wa: 'Western Australia', sa: 'South Australia' };

const KIND_HINT = {
	city: 'modern city skyline', port: 'historic harbour town with old stone buildings', island: 'small island with turquoise bays',
	coast: 'remote white sand coastline and turquoise ocean', outback: 'vast red-earth outback under a huge sky', mining: 'outback mining town, red dust, heavy machinery',
	park: 'national park wilderness landscape', town: 'quiet regional country town',
};

// 地点主视觉：每个地点一句标志性风景（英文）。游戏标签里的机场、医院、健身房、酒吧是玩法用的，画进去会让画面又挤又乱（第一次试画的教训）
const LOC_SCENE = {
	perth: 'Perth city skyline and the Swan River seen from Kings Park, gum trees in the foreground',
	fremantle: 'Fremantle heritage limestone streets, old port warehouses and fishing boat harbour',
	rottnest: 'Rottnest Island turquoise bay with white sand, low scrub and a quokka on the path',
	pinnacles: 'thousands of limestone pillars rising from golden desert sand in Nambung National Park',
	bunbury: 'Koombana Bay shallows with dolphins and a calm regional seaside town',
	'margaret-river': 'rolling vineyard rows meeting coastal forest, surf breaking on the beach beyond',
	albany: 'King George Sound with granite headlands and a humpback whale breaching',
	esperance: 'Lucky Bay with dazzling white sand, turquoise water and kangaroos on the beach',
	'wave-rock': 'Wave Rock, a giant curved granite cliff shaped like a breaking wave, wheatbelt plains',
	kalgoorlie: 'Kalgoorlie goldfields heritage main street with ornate old hotels and a vast open-cut gold mine',
	geraldton: 'Geraldton foreshore and a red-and-white striped lighthouse on a windy Indian Ocean coast',
	kalbarri: 'Nature\'s Window, a red sandstone rock arch framing the Murchison River gorge',
	'monkey-mia': 'wild dolphins in knee-deep shallows on a red-dune beach in Shark Bay',
	exmouth: 'Ningaloo Reef turquoise lagoon beside red Cape Range hills and a lighthouse on the cape',
	karijini: 'deep red banded-rock gorge with a waterfall and an emerald swimming pool',
	'port-hedland': 'huge iron ore ships in a tidal harbour, red earth and long ore trains',
	broome: 'camel train walking along Cable Beach at sunset',
	kununurra: 'Kimberley ranges, boab trees and the calm waters of Lake Argyle',
	mandurah: 'Mandurah waterfront canals with boats and dolphins at dusk',
	busselton: 'the long white timber Busselton Jetty stretching into calm turquoise water',
	pemberton: 'towering karri forest with sunlight through tall pale trunks',
	'coral-bay': 'shallow coral lagoon right off a white beach with snorkellers and reef fish',
	adelaide: 'Adelaide city on the River Torrens with parklands and the hills behind',
	glenelg: 'Glenelg seaside jetty, beach and a heritage tram on the promenade',
	hahndorf: 'Hahndorf old German village main street with stone cottages and big gum trees',
	barossa: 'Barossa Valley vineyards with an old stone winery and rolling hills',
	'mclaren-vale': 'McLaren Vale vineyards rolling down towards the coast',
	'victor-harbor': 'Granite Island causeway with a horse-drawn tram crossing to the island',
	'cape-jervis': 'Cape Jervis headland and a ferry crossing Backstairs Passage to Kangaroo Island',
	'kangaroo-island': 'Remarkable Rocks, huge orange-lichen granite boulders on a wild Kangaroo Island headland',
	'port-lincoln': 'Port Lincoln marina with tuna fishing boats on Boston Bay',
	'coober-pedy': 'Coober Pedy opal fields, pale mullock heaps and dugout homes in desert hills',
	'flinders-ranges': 'Wilpena Pound red mountain ranges, river red gums and kangaroos',
	'mount-gambier': 'the vivid cobalt Blue Lake inside a volcanic crater',
	ceduna: 'Ceduna long jetty and oyster farms on a calm bay at the edge of the Nullarbor',
};

// 事件插图的英文画面描述（提示词用英文效果更稳）；没写的事件不出图，前端用场景插画兜底。
// 有人的画面一律写背影、剪影、手部或远景，不出正脸；警察、店铺不画徽章和招牌字
const EVENT_SCENE = {
	// 西澳
	'quokka-selfie': 'a smiling quokka looking up at the camera on a sunny island path',
	'whale-shark': 'a snorkeller swimming beside a giant whale shark in clear blue water, seen from below',
	'gold-nugget': 'a hand holding a small gold nugget above red dirt, old mine headframe in the background',
	'staircase-moon': 'full moon rising over tidal mudflats, reflections forming a staircase of light',
	'pinnacles-dusk': 'limestone pillars casting long shadows across golden sand at dusk, an emu standing among them',
	'lucky-bay-roos': 'kangaroos lazing on dazzling white sand beside clear turquoise water',
	'albany-whales': 'a humpback whale mother and calf passing a harbour mouth, spray glittering in the sun',
	'natures-window': 'morning light streaming through a red sandstone rock arch over a winding river gorge',
	'spider-walk': 'a hiker seen from behind bracing hands and feet against both walls of a narrow red rock gorge above running water',
	'beehive-domes': 'aerial view from a small plane window over orange and black striped beehive-shaped sandstone domes',
	'wave-rock-top': 'looking up at a giant curved granite rock wave, a small distant figure waving from the top',
	'rain-shelter': 'heavy rain pouring off a country shop verandah, a few people seen from behind sheltering under it',
	'rainbow': 'a complete double rainbow arching over wet open country after a passing shower',
	'dolphin-visit': 'wild bottlenose dolphins in knee-deep clear shallows at sunrise',
	'super-pit-blast': 'a dust cloud rising from a blast deep inside a vast terraced open-cut gold mine, seen from a lookout',
	'flat-tyre': 'a dusty car with a flat tyre on an empty red dirt road, jack and spare wheel',
	'breakdown-overheat': 'steam pouring from under the open bonnet of a car stopped on a hot outback roadside',
	'breakdown-battery': 'a parked car with its bonnet up at a quiet country fuel station, jumper cables on the ground',
	'breakdown-belt': 'a car pulled over on a gravel shoulder, close view of a snapped engine fan belt under the bonnet',
	// 保险出险事件（还没出图，清单暂借相近的旧图，见 docs/earth-game/insurance.md §5）
	'ins-rear-end': 'two cars stopped nose to tail at a suburban traffic light after a minor rear-end bump, crumpled bumper, no number plates or lettering',
	'ins-car-breakin': 'a parked hatchback at night under a street light, driver side window smashed, glass glittering on the seat, no number plates',
	'ins-hail': 'large hailstones bouncing off the bonnet of a parked car under a dark green storm sky, no number plates',
	'ins-burglary': 'a rented apartment room in disarray, drawers pulled out and a forced door lock, seen from the doorway',
	'ins-roof-leak': 'rain water dripping from a stained ceiling into buckets in a small rented bedroom during a storm',
	'ins-lost-bag': 'an empty luggage carousel going round in a terminal arrivals hall, a traveller seen from behind waiting with a trolley',
	'roo-dusk': 'a kangaroo leaping across an outback highway at sunset, seen through a windscreen',
	'rbt': 'a roadside random breath test checkpoint at dusk, a police car with flashing blue and red lights and cones, no badges or lettering',
	'speed-late': 'a dashboard view of an open highway with a roadside speed sign and a speed camera box on a pole, daylight, no readable numbers or lettering',
	'parking-limit': 'a parked hatchback in a city street time-limited parking bay with a parking sign and a ticket under the wiper, no readable lettering',
	'hitchhiker': 'a backpacker seen from behind with thumb out at a junction on the edge of a country town',
	'busker-duet': 'a street violinist seen from the side playing on a sunny street corner, open instrument case on the ground',
	'shark-alarm': 'a lifeguard tower with a raised red flag, swimmers hurrying out of the surf onto the beach',
	'wildflowers': 'a country road through endless carpets of pink and yellow everlasting wildflowers to the horizon',
	'flies': 'a swarm of bush flies buzzing around a wide-brimmed hat in hot red outback scrub',
	'gorge-pool': 'an emerald pool at the bottom of a red banded-iron gorge',
	'pearl-offer': 'a lustrous strand of south sea pearls held out in a shadowy back lane of a small tropical pearling town, low tin-roofed buildings, only hands visible',
	'heatwave': 'heat haze shimmering over an empty bitumen road in scorching outback sun',
	'winter-swell': 'grey-white storm waves smashing against a harbour breakwater under dark winter clouds',
	'heat-check': 'two police officers seen from behind standing on a quiet town footpath, no badges or lettering, tense mood',
	'dawn-boats': 'fishing boats coming into a jetty at dawn surrounded by seagulls',
	'dusk-sunset': 'the sun sinking into the ocean, the whole beach glowing orange',
	'night-roos': 'a mob of kangaroos caught in car headlights on a dark country highway at night',
	'night-lights': 'city lights on both banks of a wide river at night with long reflections on the water',
	'freo-doctor': 'a cool afternoon sea breeze sweeping into a heritage port street, awnings and flags fluttering',
	'mandurah-crabs': 'people seen from behind wading in an estuary with scoop nets and floating tubs, hunting blue swimmer crabs',
	'bunbury-dolphins': 'bottlenose dolphins swimming close around people standing still in waist-deep bay shallows',
	'busselton-jetty-walk': 'a very long white timber jetty stretching into turquoise water, an underwater observatory at its far end',
	'margaret-cellar': 'a winery cellar door terrace with wine glasses, vineyard rows climbing the hills behind',
	'pemberton-karri': 'towering karri trees rising straight into mist, peeling bark, damp quiet forest',
	'geraldton-leaning-trees': 'old wind-bent trees leaning almost flat along the ground in open farmland',
	'hedland-ore-train': 'an endless iron ore train rolling into a port across red earth',
	'coral-bay-snorkel': 'parrotfish feeding on coral in clear knee-deep water just off a white beach',
	'monkey-mia-feeding': 'a ranger seen from behind standing in shallows while wild dolphins swim up to the beach in the morning',
	'night-milky-way': 'the Milky Way arching from horizon to horizon over dark outback with no lights',
	'night-pub-quiz': 'a cosy country pub interior at night, tables with quiz answer sheets and pens, patrons seen from behind',
	'night-turtles': 'a sea turtle crawling up a moonlit beach at night to nest',
	'night-shift-change': 'a brightly lit roadhouse at night, miners in hi-vis seen from behind queueing for hot food, red dust on their boots',
	'night-squid-jetty': 'people seen from behind fishing for squid off a lit jetty at night, glowing lures in the water',
	'night-hostel-kitchen': 'a backpacker hostel kitchen late at night, pots of noodles on the stove and a paper map on the table',
	// 店铺和场所里的通用事件
	'v-regular-nod': 'a cosy neighbourhood cafe counter in morning light, a barista seen from behind preparing a flat white',
	'v-wrong-order': 'two different plates of food on neighbouring cafe tables, one clearly the wrong dish',
	'v-cafe-laptop': 'a laptop on a cafe table beside a power point near the floor, charger cable dangling',
	'v-food-challenge': 'an enormous oversized burger and fries platter on a diner table, a stopwatch beside it',
	'v-pub-quiz': 'a lively pub on quiz night, a table with answer sheets and an empty chair, patrons seen from behind',
	'v-pub-shout': 'a round of beers being set down on a pub bar counter, hands reaching for the glasses',
	'v-gym-spot': 'a bench press rack in a weights room, a lifter seen from above the bar struggling on the last rep',
	'v-gym-trial': 'an empty weights room floor with a personal trainer seen from behind holding a clipboard',
	'v-pickup-game': 'a pickup basketball game on an outdoor court, players seen from behind waiting for one more player',
	'v-pool-lane': 'a crowded slow lane next to an empty fast lane in an outdoor public swimming pool',
	'v-pool-lifeguard': 'a lifeguard seen from behind pointing at the deep end of a public pool',
	'v-park-magpie': 'an Australian magpie swooping down through spring gum trees in a park',
	'v-park-dog': 'a friendly dog trailing its lead running across park grass',
	'v-park-bootcamp': 'a free outdoor bootcamp class on park grass, people seen from behind doing exercises',
	'v-library-group': 'library study tables with open books and flashcards, students seen from behind',
	'v-library-talk': 'a community library hall set up for a talk, rows of chairs and a projector screen',
	'v-market-markdown': 'a supermarket deli shelf with bright yellow markdown stickers on packaged food',
	'v-market-sausage': 'a community sausage sizzle stall with a barbecue and sausages in bread outside a shop',
	'v-clinic-wait': 'a quiet GP clinic waiting room, an elderly person seen from behind holding a clipboard form',
	'v-clinic-checkup': 'a doctor\'s consulting room with a blood pressure cuff on the desk',
	// 南澳
	'central-market': 'a bustling covered food market with cheese, bread and fruit stalls, shoppers seen from behind',
	'glenelg-tram': 'a modern tram arriving at its seaside terminus beside a beach and a long jetty',
	// 第 32 批出行事件：暂借相近的已有图（清单指向 glenelg-tram / hedland-ore-train / busselton-jetty-walk），按提示词重新生成后替换
	'transit-hometown': 'inside a quiet suburban commuter train carriage, two university students with backpacks chatting across the aisle, river glinting through the window',
	'rail-wheatbelt': 'view from a regional passenger train window over endless golden wheat fields and a pale salt lake under a wide sky',
	'walk-blister': 'a lone walker in sneakers sitting on a roadside kerb taping a blistered heel, a long empty suburban footpath behind',
	// 第 43 批：旅行回来的事件（插图暂借已有图，以下提示词待重新出图）
	'trip-biosecurity': 'an international arrivals hall with baggage carousels, a beagle detector dog sitting beside an open suitcase of packaged food',
	'trip-mailbox': 'a letterbox stuffed with envelopes and flyers at the front gate of a suburban house, a wheeled suitcase beside it',
	'trip-jetlag-night': 'a dark bedroom at 3 am, a phone screen glowing on the pillow, an unpacked suitcase on the floor',
	// 第二十九轮：第一批链式事件（插图暂借已有图，以下提示词待重新出图）
	'chain-jack-net': 'weathered hands mending a torn green fishing net on a wooden jetty bollard, a second netting shuttle resting on the planks, old fishing boats behind',
	'chain-jack-boat': 'pre-dawn harbour, a small open fishing boat with its engine running beside a jetty, stacked crab pots on deck, a faint orange glow on the horizon',
	'chain-jack-tale': 'sunrise over a calm harbour seen from the back of a small fishing boat heading in, a crate of blue swimmer crabs at the stern',
	'chain-mia-flyer': 'a hand pinning a latte art competition poster on the glass door of a small city cafe, coffee cups in the window',
	'chain-mia-contest': 'a latte art competition stage with espresso machines, a barista seen from behind pouring a swan pattern, a small crowd watching',
	'chain-linda-feed': 'a quokka beside a sandy island path, a sign showing do not feed the wildlife, tourists seen from behind in the distance',
	'chain-linda-survey': 'early morning by a salt lake on an island, a clipboard tally sheet held up, a quokka half hidden under a low shrub',
	// 第三十一轮：上班事件（tools/earth/comfyui/generate-events.mjs 出图）
	'w-first-day': 'a bright staff room at the back of a shop, a new employee seen from behind hanging a bag in an open metal locker, a green first aid box on the wall, a clean folded uniform on the bench',
	'w-review': 'two people sitting across a small office table with two mugs of tea, seen from the side in soft window light, one hand resting on a closed folder',
	'w-overtime': 'an empty workplace at closing time, a single worker seen from behind still at a counter under one warm lamp, a round wall clock with no numerals',
	'w-swap': 'two coworkers seen from behind looking at a paper roster grid pinned on a corkboard, coloured magnets on it',
	'w-payslip': 'a hand holding a folded pay slip next to a small notebook with hand-drawn tally marks on a kitchen table, a cup of coffee beside it',
	'w-hazard': 'a frayed electrical cable on a workplace corridor floor blocked off by a wooden chair, warm light from a doorway',
	'w-scold': 'a tense moment in a busy workplace, a worker standing with head lowered seen from behind, a supervisor silhouette with crossed arms, coworkers looking away',
	'w-cake': 'a small birthday cake with lit candles on a staff room table, paper plates, several hands reaching in, warm lamp light',
	'w-sneeze': 'a tired worker seen from the side sneezing into an elbow beside a workbench, a box of tissues and a steaming mug',
	'w-firstaid': 'a first aid class on a community hall floor, two hands pressing on the chest of one training manikin, an open defibrillator case next to it, other learners kneeling in the background',
	'w-note': 'a small handwritten thank-you card propped against a coffee cup on a counter, soft afternoon light, unreadable scribbles',
	'w-tips': 'a glass tip jar full of coins on a cafe counter, hands sorting small piles of coins beside it, a softly blurred cafe interior behind',
	'w-wallet': 'a worn brown leather wallet lying on the floor under a table in an empty venue at closing time, a broom leaning nearby',
	'w-wallet-owner': 'a visitor in a casual shirt seen from behind at a shop doorway in golden evening light, holding out a ribbon-tied pastry box to a person inside',
	'w-newbie': 'an experienced worker standing beside a nervous new coworker at a workbench in a small workshop, both seen from behind, hands demonstrating how to hold a tool',
	'w-roster': "a manager's desk with a paper roster with one empty square, a phone and a pen, late light through blinds",
	'w-complaint': 'a long handwritten letter unfolded on an office desk beside an open envelope and a desk lamp, unreadable scribbles',
	'w-barista-machine': 'an espresso machine leaking water across a cafe counter, a towel soaking it up, a queue of blurred customers behind',
	'w-barista-nuts': "a glass cafe display with slices of nut-topped cake, a customer's hand pointing at one, a barista's hand holding a small ingredient card",
	'w-guard-rip': 'a wide sandy surf beach, two swim patrol flags with a red top half and a yellow bottom half, a darker calm gap between lines of white breakers, a lifeguard in a yellow long sleeve shirt and red shorts seen from behind raising one arm',
	'w-guard-shark': 'a lifeguard tower on a sunny beach, a drone hovering, a long dark shadow in the clear water beyond the breakers, swimmers hurrying out',
	'w-guide-count': 'a small white tour bus parked on a red dirt track among tall white-barked gum trees in late afternoon light, a guide seen from behind counting a short line of hikers with backpacks',
	'w-guide-heat': 'a small hiking group resting in the thin shade of a rock overhang, a red-earth track shimmering in heat haze ahead, water bottles in hand',
	'w-miner-belt': 'a long industrial conveyor belt in a mine processing plant, one roller glowing hot with a wisp of smoke, a worker in orange hi-vis reaching for an emergency stop cord',
	'w-miner-birthday': 'a tired miner in an orange hi-vis shirt seen from behind sitting alone on a red dirt slope at dusk, holding up a phone whose small screen shows a warm family dinner, open pit mine lights far below',
	'w-truck-tired': 'view over the left shoulder of a truck driver in a right-hand drive cab, steering wheel on the right side of the dashboard, a long straight outback highway at first light through the windscreen, a small roadside rest shelter ahead',
	'w-truck-cattle': 'three cattle standing on a sealed outback highway before dawn, caught in the bright beams of a large truck, low scrub on both sides',
	'w-bar-lastdrink': "a country pub bar at night, a bartender's hands placing a glass of water in front of an empty beer glass, a slumped patron silhouette",
	'w-bar-id': "a pub bar counter with two colourful cocktails, a bartender's open hand waiting for identification, two young adults seen from behind",
	'w-farm-piece': 'a vineyard row at harvest, a farm worker in a wide straw hat and a long loose work shirt over long trousers standing upright and seen from behind, cutting a bunch of dark grapes from a waist-high vine, full picking crates on the ground along the row',
	'w-farm-snake': 'a brown snake coiled under a tipped picking crate in an orchard row, boots stepping back at the edge of the frame',
	'w-build-harness': 'a worker in a hard hat standing on the open timber roof frame of a house with nothing holding them, a coworker on the ground in the foreground seen from behind holding up an orange safety harness and a coiled rope',
	'w-build-dig': 'a half-dug trench on a building site with a shovel, a strip of orange warning tape showing in the soil, a rolled plan on the ground',
	'w-care-meal': 'a bright aged care dining room, a carer seen from behind sitting beside an elderly person with an untouched bowl of soup',
	'w-care-fall': 'a sunny aged care corridor with handrails, a carer kneeling beside an elderly person sitting on the floor, seen from behind',
	'w-it-outage': 'an office at dusk with rows of monitors all showing the same blank warning screen, a technician seen from behind in front of a server rack with blinking lights',
	'w-it-gift': 'a laptop on an office desk showing a single glowing envelope icon, several plain coloured gift cards spread on the desk beside it, a hand reaching for a desk phone',
	'w-npc-mia': 'a latte with leaf art on a wooden cafe counter between two people, only their hands and forearms visible, an espresso machine softly blurred behind',
	'w-npc-bill': "a bench with muddy work boots and a hard hat in a mine change room doorway, a worker's hand holding out a brown paper bag with a hot meat pie, red dust on the floor",
	'w-npc-dave': 'two long road trains parked side by side at a red dirt depot at sunrise, a driver leaning an arm out of the open right-hand side window of the nearer truck',
	'w-npc-ruby': 'two small groups of hikers meeting on a ledge above a red rock gorge with a deep dark pool below, a guide in a wide hat seen from behind pointing at the rock wall',
	'w-npc-mack': 'a ute tray loaded with crates of ripe yellow and red mangoes at the edge of a mango orchard, two people seen from behind lifting the last crate',
	'hahndorf-bakery': 'a nineteenth-century German stone village street with a bakery displaying pretzels and sausages',
	'barossa-vintage': 'the open door of an old stone wine cellar with oak barrels, gnarled old vines outside',
	'mclaren-coast': 'vineyards rolling downhill to coastal cliffs and a sandy beach',
	'horse-tram': 'a big draught horse pulling a double-decker tram along a causeway towards a granite island',
	'heysen-start': 'a wooden walking trail marker post beside a ferry jetty, a ferry docking at a rugged headland',
	'remarkable-rocks': 'huge wind-hollowed granite boulders with orange lichen on a headland, sea lions on a beach in the distance',
	'tuna-port': 'a harbour crowded with tuna fishing boats, circular sea cage pens out in the bay',
	'opal-noodling': 'pale mullock heaps of opal mining tailings in desert hills, a hand sifting rocks with a flash of opal colour',
	'wilpena-wallaby': 'a yellow-footed rock wallaby with a ringed yellow and black tail crouching in a rock crevice',
	'blue-lake': 'a vivid cobalt blue lake inside a volcanic crater ringed by cliffs',
	'ceduna-oysters': 'freshly shucked oysters on ice at a small jetty-side shack, oyster leases on a calm bay',
	// 主要路线（实地路线）的事件（v22）：珀斯、弗里曼特尔、阿德莱德的路线共用，只写普通城市街景
	'trail-quay-start': 'a phone with a walking map held up at the start of a city riverside promenade, morning light',
	'trail-library-seat': 'an empty seat by a big window in a quiet modern public library reading room',
	'trail-asian-grocer': 'shelves of colourful Asian sauces, noodles and snacks in a small city grocery store',
	'trail-notice-board': 'a cork notice board crowded with handwritten flyers and tear-off phone number strips',
	'trail-prison-gate': 'tall pale limestone walls and a heavy old gatehouse of a nineteenth-century prison on a hill',
	'trail-city-view': 'a hilltop lookout over a modern city skyline beside a wide blue river, gum trees in the foreground',
	'trail-along-busker': 'a street guitarist seen from the side on a sunny pedestrian mall, open guitar case with coins',
	'trail-along-crossing': 'a pedestrian crossing at a city intersection, people seen from behind waiting for the green signal',
	'trail-along-sea-breeze': 'gum tree leaves and shop awnings blowing in a cool afternoon breeze on a quiet street',
	'trail-along-stairs': 'a long steep flight of outdoor stairs climbing a bushland hillside, a jogger seen from behind',
};

// 南澳事件写 South Australia，其余西澳。店铺通用事件两州都会触发：只写普通郊区，并点名不要地标（只写 Australia 时画出了悉尼歌剧院、海港大桥和乌鲁鲁）
const SA_IDS = new Set(SA_EVENTS.map((e) => e.id));
const VENUE_IDS = new Set(VENUE_EVENTS.map((e) => e.id));
const TRAIL_IDS = new Set(TRAIL_EVENTS.map((e) => e.id));
const eventPlace = (id) => (SA_IDS.has(id) ? 'South Australia' : VENUE_IDS.has(id) ? 'an ordinary Australian suburb, no famous landmarks, bridges, opera house or monoliths in view' : TRAIL_IDS.has(id) ? 'an ordinary Australian city centre, no famous landmarks, bridges, opera house or monoliths in view' : 'Western Australia');

// NPC 头像：半身像，背景是他们的常驻地点。都是虚构角色：写「原创、不像任何真人或名人」，不写族裔，只写年龄、职业和穿着。
// 画面方形，页面上只显示 56px，压成 256 宽
export const PORTRAIT_STYLE = 'head and shoulders portrait of a fictional original character, not resembling any real person or celebrity, friendly expression looking at the viewer, face centred, stylized realism CGI game character portrait, soft warm light, softly blurred background, no text, no logos, no watermark';
const NPC_LOOK = {
	mia: 'a woman around thirty, barista apron over a black t-shirt, hair tied up, busy city cafe with an espresso machine behind her',
	jack: 'a weathered old fisherman around seventy, white stubble, wool beanie and faded work shirt, fishing harbour with old boats behind him',
	linda: 'a woman in her forties, park ranger in a khaki uniform shirt and wide-brimmed hat, island scrub and turquoise bay behind her',
	leo: 'a sun-tanned man around thirty with salty wavy hair, rash vest, surf beach with breaking waves behind him',
	nan: 'a warm woman in her sixties, cardigan, holding a teapot, cosy seaside guesthouse porch behind her',
	bill: 'a burly miner in his fifties, orange hi-vis work shirt with red dust on it, old outback hotel bar behind him',
	sam: 'a man in his thirties, dive guide in a zipped-up black wetsuit with a dive mask pushed up on his forehead, turquoise reef water behind him',
	dave: 'a road train truck driver in his fifties, cap and flannel shirt, long truck cab lit up at night behind him',
	yuki: 'a Japanese-Australian woman in her forties, elegant linen shirt, small pearl earrings, tropical pearl shop behind her',
	tom: 'a rock lobster boat captain in his fifties, oilskin jacket, sun-creased face, fishing port at dawn behind him',
	harry: 'a retired lighthouse keeper around seventy, grey beard, navy knitted jumper, harbour museum with a ship model behind him',
	ruby: 'a woman around thirty, gorge guide in a sun shirt and cap, red banded rock gorge behind her',
	rosa: 'a cheerful grandmother in her late sixties, volunteer polo shirt and sun visor, calm bay shallows behind her',
	mack: 'a mango farmer in his fifties, broad-brimmed hat and work shirt, rows of mango trees and an irrigation channel behind him',
	greta: 'a winemaker woman around forty, rolled-up sleeves, holding a glass of red wine, old stone winery and vineyard behind her',
	kev: 'an opal miner in his fifties, dusty singlet and miner helmet with a lamp, pale underground dugout walls behind him',
	ayla: 'a woman around thirty, wildlife ranger in a green uniform shirt, wild coastal headland with sea lions on the beach behind her',
};

// ── 界面配图（设计清单见 docs/earth-game/cg-screens.md）──
// 小图（行内缩略图、图鉴格子）：方形构图、一个主体、背景简单，页面上只显示 48–56px，压成 256 宽
export const THUMB_STYLE = 'cinematic CGI game art, stylized realism, warm golden light, square composition, one clear subject centred and filling most of the frame, simple uncluttered background, reads clearly as a small thumbnail, highly detailed, no text, no lettering on signs, no logos, no watermark, no identifiable people';
// 不分州的通用画面（职业、住处、课程、证书……）：写普通郊区并点名不要地标
const GENERIC_PLACE = 'an ordinary Australian setting, no famous landmarks, bridges, opera house or monoliths in view';
const LOC_AREA = new Map(AREAS.flatMap((a) => a.locations.map((l) => [l.id, REGION_EN[a.id] ?? 'Western Australia'])));
const placeOf = (locId) => LOC_AREA.get(locId) ?? 'Western Australia';

// 收费体验：今天页「体验」卡每行左边的缩略图，也用在成长页的收藏册（exp:<id>）
const EXP_SCENE = {
	'rottnest-cycle': 'a bicycle parked on a coastal path above a small turquoise bay on a low scrubby island',
	'prison-night': 'a torch beam lighting a dark nineteenth-century limestone prison corridor lined with heavy cell doors',
	'swan-cruise': 'the open deck of a white river sightseeing cruise boat in bright daytime, wide blue river with a city skyline on one bank and a port town ahead',
	'margaret-dinner': 'a long dinner table set with wine glasses among vineyard rows at golden hour',
	'albany-whales': 'a humpback whale breaching right beside a small whale watching boat',
	'lucky-bay': 'a dusty four-wheel-drive parked on dazzling white sand with kangaroos lazing beside turquoise water',
	'pinnacles-stars': 'the Milky Way glowing above limestone pillars in a desert at night',
	'kalbarri-skywalk': 'a cantilevered steel skywalk platform jutting out over a deep red sandstone river gorge',
	'monkey-mia-feed': 'a hand offering a small fish to a wild dolphin in clear knee-deep water',
	'super-pit-tour': 'a giant mining haul truck on the terraced floor of a vast open-cut gold mine',
	'wave-rock-dawn': 'first dawn light creeping over the crest of a giant curved granite rock wave',
	'whale-shark-swim': 'a snorkeller in a full-length wetsuit seen from behind swimming beside a giant spotted whale shark in blue water',
	'karijini-canyon': 'a person in a long-sleeve rash vest and board shorts seen from behind leaping into an emerald pool at the bottom of a red banded-rock gorge',
	'broome-camels': 'a line of camels silhouetted on a wide beach against a huge orange sunset',
	'bungle-flight': 'view from a small plane window over orange and black striped beehive-shaped sandstone domes',
	'fest-wildflower-walk': 'a narrow walking trail through carpets of pink and yellow wildflowers on a red gorge rim',
	'fest-race-day': 'racehorses thundering past a country racecourse grandstand, spectators in fancy hats seen from behind',
	'fest-skyshow': 'fireworks bursting over a wide river at night, picnic blankets on the grassy bank in the foreground',
	'fest-surf-final': 'spectators seen from behind on a grassy headland watching a surfer ride a big wave at a reef break, white contest marquees nearby',
	'fest-long-table': 'a long communal table set under tall forest trees in dappled afternoon light, plated courses and wine glasses all along it',
	'fest-street-show': 'a street performer seen from behind juggling flaming torches high above a heritage street crowd',
	'fest-whale-watch': 'a coastal timber boardwalk above a calm bay with a whale spouting close to shore, a person seen from behind leaning on the rail',
	'fest-lantern-walk': 'a long Chinese dragon carried along a tin-roofed tropical town street in a daytime float parade, crowds seen from behind',
	'bunbury-dolphin-cruise': 'a small eco cruise boat on a calm sheltered bay with wild bottlenose dolphins surfacing beside it',
	'bunbury-dolphin-zone': 'people seen from behind standing knee-deep in clear shallow water at a beach as a wild dolphin glides past',
	'geraldton-seal-kayak': 'sea kayaks paddling toward a low rocky islet where sea lions bask, a coastal town behind',
	'chapman-fishing': 'a fishing rod over a calm farm dam surrounded by dry grass and gum trees',
	'hedland-harbour-tour': 'a small boat on red-tinged water passing beneath the towering hull of a giant iron ore carrier at a port',
	'hedland-tower': 'view from a control tower window over a busy industrial harbour with tugboats guiding a huge ship',
	'mandurah-dolphin-cruise': 'a cruise boat gliding along a residential canal lined with jetties as a dolphin fin breaks the water',
	'mandurah-jetski': 'a jet ski seen from behind skimming across a wide calm estuary with wading birds on a sandbar',
	'busselton-observatory': 'an underwater observatory window looking out at colourful corals and fish growing on old jetty pylons',
	'ngilgi-cave': 'a softly lit limestone cave chamber full of stalactites and stalagmites',
	'gloucester-tree': 'looking down a spiral of steel pegs hammered into a giant karri tree trunk, a forest canopy far below',
	'beedelup-falls': 'a small suspension bridge over a tumbling forest waterfall among tall karri trees',
	'coral-bay-snorkel': 'a snorkeller seen from behind floating over coral heads in clear turquoise water right off a white beach',
	'coral-bay-glass-boat': 'looking down through the glass floor of a boat at colourful coral and a sea turtle',
	'rottnest-bayseeker': 'a small tour bus parked on a coastal road above a turquoise bay on a low scrubby island',
	'pinnacles-drive': 'a car driving along a sandy track winding between thousands of limestone pillars in a yellow desert',
	'great-ocean-drive': 'a coastal road curving above a string of white beaches and turquoise bays with granite headlands',
	'hippos-yawn': 'a huge hollowed granite boulder shaped like a yawning hippo mouth beside a bush walking trail',
	'hamelin-stromatolites': 'a boardwalk over very still shallow water dotted with dark rounded stromatolite mounds',
	'karijini-night-sky': 'a telescope on red earth under a dazzling night sky full of stars and the Milky Way',
	'lake-argyle-cruise': 'a cruise boat on a vast still lake surrounded by red rocky ranges in the Kimberley',
	'sa-museum': 'a grand old museum hall with a giant squid specimen and dinosaur skeleton',
	'adelaide-botanic': 'a Victorian-era glass conservatory in a botanic garden with giant water lilies in front',
	'glenelg-beachouse': 'a colourful seaside amusement building with a water slide and carousel beside a beach',
	'dolphin-sanctuary-kayak': 'a kayak seen from behind paddling through mangroves on a calm tidal inlet with a dolphin fin nearby',
	'hahndorf-walk': 'a main street of a historic German-style village with half-timbered cottages and big old trees',
	'the-cedars': 'an old painter\'s studio with an easel by a window overlooking a garden and huge gum trees',
	'barossa-tasting': 'a row of wine tasting glasses on a timber bar at a cellar door with vineyards outside the window',
	'barossa-market': 'a busy country farmers market under an old shed with stalls of bread, fruit and preserves',
	'shiraz-trail': 'a bicycle on a flat gravel rail trail running between vineyard rows under blue sky',
	'darenberg-cube': 'a quirky glass cube-shaped building rising above vineyard rows',
	'seal-island-cruise': 'a small cruise boat off a granite island with sea lions lounging on the rocks',
	'granite-island-walk': 'a long causeway leading out to a small island of huge rounded granite boulders',
	'deep-creek-walk': 'a walking trail along steep green sea cliffs above a wild rocky cove',
	'cape-jervis-fishing': 'fishing rods on the back of a charter boat on a deep blue ocean at dawn',
	'seal-bay-boardwalk': 'a timber boardwalk winding over sand dunes down to a beach where sea lions sleep',
	'remarkable-rocks': 'huge wind-sculpted orange-lichened granite boulders on a dome above the ocean',
	'blue-lake-walk': 'a deep cobalt blue crater lake ringed by steep green walls and a walking path',
	'umpherston-sinkhole': 'a sunken garden at the bottom of a limestone sinkhole with ferns and hanging vines',
	'shark-cage-dive': 'a great white shark gliding past a steel diving cage in blue water',
	'sea-lion-swim': 'a playful sea lion swimming close to a snorkeller in clear green water',
	'opal-mine-tour': 'a narrow underground mine tunnel lit by a miner\'s lamp with flecks of opal in the rock',
	'umoona-museum': 'an underground museum room carved into pale sandstone with opal display cases',
	'wangara-lookout': 'a lookout over a vast natural ring of jagged ranges enclosing a basin of gum trees',
	'blinman-mine': 'old timber supports in a historic copper mine tunnel with green copper stains on the rock',
	'oyster-deck': 'a timber platform out on a calm bay among oyster racks, a plate of fresh oysters in front',
	'ceduna-jetty': 'a long old timber jetty stretching into a calm bay at sunset with a few people fishing',
	'rottnest-snorkel-boat': 'snorkelers floating over limestone reef and ledges in clear turquoise water beside a moored dive boat off a low island',
	'wild-seafood-cruise': 'a crew member hauling a dripping lobster pot over the side of a small boat on open blue ocean, a seafood platter on deck',
	'bunbury-wildlife-park': 'kangaroos lying in dappled shade inside a small country wildlife park with a timber fence and visitors watching',
	'raptor-centre': 'a wedge-tailed eagle swooping low over an outdoor bird of prey flight display area in eucalypt forest, seated audience',
	'recherche-cruise': 'a small cruise boat passing granite islands in a deep blue southern ocean archipelago with sea lions on the rocks',
	'dirk-hartog-day': 'a four wheel drive parked on top of rugged red and white coastal cliffs above a wild turquoise ocean on a remote island',
	'ningaloo-glass-boat': 'looking down through the glass floor panels of a boat at coral and tropical fish, passengers leaning over the window',
	'willie-creek-pearls': 'a pearl farm technician opening an oyster shell to show a lustrous pearl beside a tidal creek with mangroves',
	'cleland-wildlife': 'a visitor hand-feeding a kangaroo on a grassy bushland path in a hills wildlife park, a koala in a nearby gum tree',
	'big-duck-boat': 'a fast rigid inflatable boat with passengers in red jackets bouncing over swell toward a rocky island with seals',
	'engelbrecht-cave': 'a guided group with headlamps walking through a dry limestone cave chamber under a city, smooth pale rock walls',
	'fest-lantern-float': 'glowing paper lanterns floating on a dark calm inlet at night',
	'fest-lights-cruise': 'a cruise boat gliding past canal homes decorated with colourful Christmas lights at night',
	'fest-sunshine-market': 'a daytime country town float parade on a sunny seaside street, food stalls on a park lawn behind, people seen from behind',
	'fest-fringe-show': 'the inside of a small circus-style tent theatre with a spotlit stage and seated audience seen from behind',
	'fest-christmas-market': 'a Christmas design market in a grassy village park at dusk, white marquee stalls of handmade ceramics, candles and prints under string lights, people browsing',
	'fest-tuna-toss': 'a crowd seen from behind watching a contestant swing a large fish to throw it on a seaside lawn',
	'fest-opal-night': 'fireworks over an outback town sports oval at night, pale mine mullock heaps on the horizon, crowd seen from behind',
	'fest-kimberley-moon': 'a full moon rising over red ranges behind an outdoor concert stage, crowd on the grass seen from behind',
	'fest-ki-race-day': 'spectators in hats seen from behind at a rustic country racecourse rail as horses thunder past',
};

// 摄影任务：今天页「摄影任务」卡顶上的目标画面（photo:<id>），宽图
const PHOTO_SCENE = {
	'swan-dusk': 'pink and orange sunset clouds reflected on a wide calm river with a city skyline and black swans',
	'freo-dawn': 'small fishing boats motoring out of a heritage port harbour at dawn, seagulls overhead',
	'quokka-sun': 'a quokka basking in warm sunshine on a sandy island path, low scrub around it',
	'jetty-rain': 'a very long white timber jetty stretching into a grey sea on a rainy day, raindrops dimpling the water',
	'pinnacles-stars': 'the Milky Way arching above thousands of limestone pillars in a desert at night',
	'wave-noon': 'harsh midday sun on a giant curved granite rock wave under a deep blue sky',
	'coral-blue': 'crystal clear turquoise water over coral heads right off a white beach, seen from above',
	'cable-sunset': 'a camel train walking along a beach in front of a setting sun, long reflections on wet sand',
};

// 节日：节日卡顶上的封面（fest:<id>），宽图
const FEST_SCENE = {
	wildflower: 'red gorge cliffs and a coastal clifftop walking trail covered in spring wildflowers, orchids and banksias, no people',
	'goldfields-cup': 'racegoers in hats seen from behind at a dusty country racecourse, horses racing down the straight',
	skyshow: 'a drone light show and fireworks over a wide city river at night, crowds on picnic blankets on the bank seen from behind',
	'surf-pro': 'a surfing contest on a big reef break, white marquees and spectators on the clifftop seen from behind',
	'pearl-festival': 'a long Chinese dragon and decorated floats in a street parade through a tin-roofed tropical town, crowds seen from behind',
	'gourmet-escape': 'a long lunch table set in a forest clearing with plated dishes and glasses of local wine, guests seen from behind',
	'street-arts': 'stilt walkers and jugglers performing in a heritage street packed with spectators seen from behind',
	'whale-season': 'whale watching boats in a wide bay as humpback whales spout, people at a seaside lookout seen from behind',
	'south-west-japan': 'paper lanterns hanging over a park festival with food stalls and a taiko drum stage at dusk',
	'christmas-lights': 'canal-side houses covered in Christmas lights reflected in still water at night',
	'sunshine-festival': 'a country town parade with decorated floats on a seaside street in bright sunshine',
	'adelaide-fringe': 'a city park transformed into a fringe festival hub with colourful tents and fairy lights at night',
	'christkindlmarkt': 'a Christmas design market in a village park at dusk with white marquee stalls and string lights, old stone shopfronts of a German-heritage main street behind the trees',
	'tunarama': 'a seaside festival on a foreshore lawn with a stage, crowds seen from behind and fishing boats in the bay',
	'opal-festival': 'an outback town street parade with bunting, pale desert hills and mine mullock heaps behind, crowd seen from behind',
	'ord-valley-muster': 'a big outdoor stage beside a lake under red ranges at dusk, crowd on picnic blankets seen from behind',
	'ki-racing': 'a small country racecourse on an island with horses racing past a rustic grandstand',
};

// 车行和「档案」里的车（veh:<id>），方形
const VEH_SCENE = {
	motorbike: 'a road motorbike parked on the shoulder of a coastal highway',
	car: 'a modest used family hatchback parked on a quiet suburban street',
	'4wd': 'a dusty four-wheel-drive with a roof rack on a corrugated red dirt track',
	campervan: 'a white pop-top campervan parked under gum trees at a quiet campsite',
};

// 可买的房产（prop:<id>），方形；房产在哪个州按 loc 写
const PROP_SCENE = {
	'kal-cottage': 'an old tin-roofed miner\'s cottage with a front verandah, distant lights of an open-cut mine at dusk',
	'perth-apartment': 'a small city apartment balcony overlooking a wide river and skyline',
	'freo-terrace': 'a row of century-old limestone terrace houses on a heritage port street',
	'margaret-townhouse': 'a modest two-storey townhouse just behind the main street of Margaret River, with a small rear courtyard and surf gear drying on a clothesline',
	'margaret-beach-house': 'a timber beach house with a deck behind coastal dunes, a surf break beyond',
	'adelaide-villa': 'a bluestone cottage with cast iron lace on its front verandah on a leafy old street',
	'glenelg-unit': 'a low seaside apartment block beside a beach and a long jetty at sunset',
	'coober-dugout': 'the entrance of an underground dugout home cut into a pale desert hillside, a ventilation pipe poking out on top',
};

// 租住的住处（home:<id>），方形
const HOME_SCENE = {
	// v105 公司营地先借用已有露营地缩略图；提示词保留，后续可按同一素材流程重出。
	'mine-camp': 'a remote mining company accommodation camp with rows of compact dongas, a shared dining hall and red dirt at dawn',
	room: 'a small tidy share-house bedroom with a single bed, a desk and a backpack on the floor',
	flat: 'a compact modern one-bedroom apartment interior with a small kitchen and a sofa in afternoon light',
	beach: 'a small weatherboard beach shack with a verandah just above the sand, ocean beyond',
	campground: 'a caravan park powered site with a campervan, a barbecue and gum trees at dusk',
	seaview: 'a high-rise apartment balcony looking out over the ocean',
	dugout: 'the inside of an underground home carved into pale sandstone, arched rooms lit by warm lamps',
};

// 职业（career:<id>），方形；有人只写背影或手
const CAREER_SCENE = {
	barista: 'a barista\'s hands pouring latte art into a cup beside a chrome espresso machine',
	lifeguard: 'a red and yellow surf rescue board and flags on a sunny beach, a lifesaver seen from behind watching the waves',
	guide: 'a tour guide in a wide-brimmed hat seen from behind leading a small group along a red rock trail',
	miner: 'a hard hat with a head lamp and an orange hi-vis vest resting on a crate above vast open-cut mine terraces',
	trucker: 'a long road train truck pulling three trailers along an empty outback highway',
	bartender: 'a bartender\'s hands pulling a beer from a tap at a timber pub counter',
	farmhand: 'a farmhand seen from behind driving a tractor through golden wheat paddocks',
	builder: 'a tradie in a hard hat and hi-vis vest seen from behind carrying timber frames across a suburban house building site',
	carer: 'a carer\'s hands holding an elderly resident\'s hand beside a cup of tea in a bright aged care lounge',
	'it-support': 'a help desk worker seen from behind fixing a laptop at a tidy office desk with two monitors and cables',
};

// 课程（course:<id>），方形
const COURSE_SCENE = {
	'driving-school': 'a learner driver\'s view over a steering wheel onto a quiet suburban road, an instructor\'s hand pointing ahead',
	'surf-school': 'soft foam surfboards lined up on the sand, beginners in long-sleeve rash vests seen from behind practising standing up',
	'personal-trainer': 'kettlebells and dumbbells on a rubber floor, a trainer seen from behind holding a clipboard',
	'run-club': 'a group of runners seen from behind on a riverside path at sunrise',
	networking: 'an evening workshop room with small round tables, coffee cups and people seen from behind chatting',
	bushcraft: 'a local guide\'s hand pointing at native bush plants in red sandy scrub, a compass in the other hand',
	negotiation: 'two pairs of hands across a table over a blank notepad and a calculator, mid deal',
};

// 职业证书（cert:<id>），方形
const CERT_SCENE = {
	rsa: 'a hand politely pushing a glass of beer back across a pub counter',
	'barista-cert': 'a perfect rosetta latte art in a cup on a saucer next to a steel milk jug',
	'bronze-medallion': 'a lifesaver in a long-sleeve rash vest and swim cap seen from behind swimming a rescue tube out through the surf',
	'wilderness-first-aid': 'an open first aid kit with a splint and bandages on a rock in the bush',
	'mine-induction': 'safety boots, a hard hat, ear muffs and a hi-vis vest laid out neatly on a bench, red dust',
	'hr-licence': 'side view of a heavy prime mover truck with a long trailer on an open highway',
	'tractor-ticket': 'a tractor and a forklift in a farm shed yard beside hay bales',
	'white-card': 'a blank plastic safety induction card lying on a hard hat next to steel-capped boots at a building site, no readable text',
	'first-aid': 'hands practising CPR compressions on a training manikin on a classroom floor, a first aid kit beside it',
};

// 鱼获图鉴（fish:<id>），方形；钓到前页面仍显示问号
const FISH_SCENE = {
	herring: 'an Australian herring',
	mullet: 'a sea mullet',
	whiting: 'a King George whiting',
	'black-bream': 'a black bream',
	salmon: 'an Australian salmon',
	squid: 'a southern calamari squid',
	'blue-crab': 'a blue swimmer crab',
	'pink-snapper': 'a pink snapper',
	dhufish: 'a West Australian dhufish',
	trevally: 'a golden trevally',
	mackerel: 'a Spanish mackerel',
	barramundi: 'a barramundi',
};

// 页头横幅和空状态：宽图，页面里只显示一条（object-fit: cover）
// 页头横幅和空状态插图（banner:<页>、empty:<空状态>）从 2026-12-23 起改用远程 ComfyUI 的雕版画，任务在 ui-art.mjs
// 自然现象：自然现象卡和自然图鉴的缩略图（nature:<id>），方图
const NATURE_SCENE = {
	'staircase-moon': 'a huge full moon rising over glistening tidal mudflats at dusk, moonlight reflecting in rows of shallow pools forming glowing steps toward the moon',
	'milky-way': 'the arching Milky Way core glowing above thousands of small pale limestone pinnacles in a desert on a moonless night, thousands of stars, no large monolith',
	aurora: 'green and crimson aurora australis curtains glowing low over a dark southern ocean horizon seen from a rocky headland at night',
	'eta-aquariids': 'a long-exposure night sky photo with several thin, faint white meteor streaks like fine scratches of light among the stars, pre-dawn blue glow on a flat outback horizon, small and delicate, no fireballs, no flames',
	geminids: 'a long-exposure starry midnight sky with many thin white and pale green meteor streaks radiating from one point, silhouetted desert scrub below, delicate light trails, no fireballs, no flames, no rocks in the sky',
	'whales-albany': 'a humpback whale tail fluke rising out of a calm blue sound beside granite headlands, viewed from a coastal boardwalk',
	'whales-perth': 'a humpback whale breaching off a turquoise island coast with white sand and limestone, spray in the air',
	'whales-victor-harbor': 'a southern right whale mother and calf surfacing in shallow green bay water close to a rocky shore',
	'whales-head-of-bight': 'towering limestone cliffs above turquoise shallow water with several dark southern right whales and calves below, aerial clifftop view',
	'turtle-nesting': 'a green sea turtle digging a nest on a moonlit sandy beach at night, tiny hatchling turtles heading toward the waves',
	'coral-spawning': 'underwater night scene of a coral reef releasing clouds of tiny pink and lilac egg bundles drifting upward like underwater fireworks',
	'salmon-run': 'a huge dark school of silver salmon swirling inside a breaking wave on a white sand beach with granite boulders',
	'wildflowers-midwest': 'a carpet of yellow, white and pink everlasting daisies stretching across red sandy bushland under a blue sky',
	'wildflowers-esperance': 'coastal heathland in spring bloom with white and purple wildflowers along a winding road toward a granite peak and turquoise sea',
	'pink-lake-hutt': 'a vast bubblegum pink salt lagoon under bright midday sun with a thin white salt shoreline and blue sky',
	'pink-lake-macdonnell': 'a causeway road dividing a bright pink salt lake on one side from a blue lake on the other, aerial view',
	'blue-lake': 'a perfectly round volcanic crater lake glowing vivid cobalt blue surrounded by green crater walls on a sunny summer day',
	'dinosaur-footprints': 'three-toed dinosaur footprint fossils pressed into a flat rock shelf exposed at low tide beneath red sandstone cliffs',
};


/** 界面配图任务：键名前缀 → 场景表；square 的出 1024×1024 并压成 256 宽，其余 1536×1024 */
function screenJobs() {
	const jobs = [];
	const square = (key, file, scene, place) => jobs.push({ key, file, prompt: `${scene}, ${place}, ${THUMB_STYLE}`, size: '1024x1024', width: 256 });
	const wide = (key, file, scene, place, width) => jobs.push({ key, file, prompt: `${scene}, ${place}, ${STYLE}`, width });
	for (const e of EXPERIENCES) if (EXP_SCENE[e.id]) square(`exp:${e.id}`, `exp-${e.id}.png`, EXP_SCENE[e.id], placeOf(e.loc));
	for (const q of PHOTO_QUESTS) if (PHOTO_SCENE[q.id]) wide(`photo:${q.id}`, `photo-${q.id}.png`, PHOTO_SCENE[q.id], placeOf(q.loc), 960);
	for (const f of FESTIVALS) if (FEST_SCENE[f.id]) wide(`fest:${f.id}`, `fest-${f.id}.png`, FEST_SCENE[f.id], placeOf(f.loc), 960);
	for (const v of VEHICLES) if (VEH_SCENE[v.id]) square(`veh:${v.id}`, `veh-${v.id}.png`, VEH_SCENE[v.id], GENERIC_PLACE);
	for (const p of PROPERTIES) if (PROP_SCENE[p.id]) square(`prop:${p.id}`, `prop-${p.id}.png`, PROP_SCENE[p.id], placeOf(p.loc));
	for (const h of HOMES) if (HOME_SCENE[h.id]) square(`home:${h.id}`, `home-${h.id}.png`, HOME_SCENE[h.id], GENERIC_PLACE);
	for (const c of CAREERS) if (CAREER_SCENE[c.id]) square(`career:${c.id}`, `career-${c.id}.png`, CAREER_SCENE[c.id], GENERIC_PLACE);
	for (const c of COURSES) if (COURSE_SCENE[c.id]) square(`course:${c.id}`, `course-${c.id}.png`, COURSE_SCENE[c.id], GENERIC_PLACE);
	for (const c of CERTS) if (CERT_SCENE[c.id]) square(`cert:${c.id}`, `cert-${c.id}.png`, CERT_SCENE[c.id], GENERIC_PLACE);
	for (const f of FISH) if (FISH_SCENE[f.id]) square(`fish:${f.id}`, `fish-${f.id}.png`, `side view of ${FISH_SCENE[f.id]} freshly caught, lying on wet timber jetty boards`, 'Western Australian coast');
	for (const n of NATURE) if (NATURE_SCENE[n.id]) square(`nature:${n.id}`, `nature-${n.id}.png`, NATURE_SCENE[n.id], placeOf(n.locs[0]));
	jobs.push(...uiJobs());
	return jobs;
}
/** 界面配图的类别：键名前缀、尺寸和「每项都要有图」用的数据（测试和文档共用） */
export const SCREEN_KINDS = {
	exp: { square: true, ids: Object.keys(EXP_SCENE) },
	photo: { square: false, ids: Object.keys(PHOTO_SCENE) },
	fest: { square: false, ids: Object.keys(FEST_SCENE) },
	veh: { square: true, ids: Object.keys(VEH_SCENE) },
	prop: { square: true, ids: Object.keys(PROP_SCENE) },
	home: { square: true, ids: Object.keys(HOME_SCENE) },
	career: { square: true, ids: Object.keys(CAREER_SCENE) },
	course: { square: true, ids: Object.keys(COURSE_SCENE) },
	cert: { square: true, ids: Object.keys(CERT_SCENE) },
	fish: { square: true, ids: Object.keys(FISH_SCENE) },
	nature: { square: true, ids: Object.keys(NATURE_SCENE) },
	banner: { square: false, ids: UI_ART.filter((a) => a.kind === 'wide').map((a) => a.key.split(':')[1]) },
	empty: { square: false, ids: UI_ART.filter((a) => a.kind === 'empty').map((a) => a.key.split(':')[1]) },
};

export function buildJobs() {
	const jobs = [];
	for (const area of AREAS) {
		const place = REGION_EN[area.id] ?? 'Australia';
		for (const l of area.locations) {
			jobs.push({
				key: l.id,
				file: `${l.id}.png`,
				prompt: `${LOC_SCENE[l.id] ?? `${l.en}, ${KIND_HINT[l.kind]}`}, ${place}, ${STYLE}`,
			});
		}
	}
	for (const e of EVENTS) {
		const scene = EVENT_SCENE[e.id];
		if (!scene) continue;
		jobs.push({ key: `event:${e.id}`, file: `event-${e.id}.png`, prompt: `${scene}, ${eventPlace(e.id)}, ${STYLE}` });
	}
	jobs.push(...screenJobs());
	for (const n of NPCS) {
		const look = NPC_LOOK[n.id];
		if (!look) continue;
		jobs.push({ key: `npc:${n.id}`, file: `npc-${n.id}.png`, prompt: `${look}, ${PORTRAIT_STYLE}`, size: '1024x1024', width: 256 });
	}
	return jobs;
}
