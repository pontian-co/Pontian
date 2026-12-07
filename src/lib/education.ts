// Pitch pages for education creators, one per handle at /education/<handle>.
// Every figure about a creator is taken from a public page listed in `sources`.

export type DemoQuestion = {
  topic: string;
  position: string;
  stem: string;
  instruction: string;
  multiple: boolean;
  choices: { text: string; correct: boolean }[];
  rationale: string;
};

export type TeamMember = { name: string; role: string; active: string; steps: { name: string; done: boolean }[] };

// What the visitor can try on the page: a question in the exam's format, or a
// manager's view of a team working through a training path.
export type Demo = { heading: string; body: string; caption: string; rail: string[] } & (
  | { kind: "question"; streak: string; question: DemoQuestion }
  | { kind: "team"; firm: string; path: string; people: TeamMember[]; assign: string }
);

// The calculator compares one-off sales with recurring revenue, either from
// individual members or from firms buying seats.
export type UpsideModel =
  | { kind: "members"; students: number; studentsMax: number; oneOff: number; oneOffLabel: string; share: number; price: number; months: number }
  | { kind: "seats"; sales: number; salesMax: number; oneOff: number; firms: number; firmsMax: number; seats: number; seatPrice: number; members: number; membersMax: number; memberPrice: number };

export type ModuleIcon = "bank" | "exam" | "daily" | "live" | "notes" | "tutors" | "path" | "manager" | "courses" | "tools" | "credits";

/* The 3D story behind the first six chapters. Yellow is kept for the creator. */

// Colours for a follower's clothes: scrubs or a vest, trousers, and a helmet.
export type Outfit = { top: string; low?: string; hat?: string };

// A street where the creator's sign sends followers into someone else's building, and
// later into their own. `price` is the plan the creator's code sells.
export type StreetStory = { kind: "street"; family: "nurse"; outfits: Outfit[]; code: string; rival: string; ticker: string; price: number; labels: [string, string]; own: { sign: string; ticker: string; labels: [string, string] } };
// A yard of separate pieces beside someone else's bridge, later built into one of the creator's own.
export type SiteStory = { kind: "site"; family: "engineer"; outfits: Outfit[]; link: string; rival: string; tags: string[]; labels: [string, string]; own: { sign: string; from: string; to: string; labels: [string, string] } };
export type Story = StreetStory | SiteStory;

export type Creator = {
  handle: string;
  first: string;
  name: string;
  platform: string;
  description: string;
  hero: string;
  reach: { value: string; label: string }[];
  today: { heading: string; body: string };
  story: Story;
  yours: { heading: string; body: string };
  build: { heading: string; body: string };
  modules: { name: string; detail: string; icon: ModuleIcon }[];
  demo: Demo;
  // What the creator's audience buys elsewhere today, feature by feature.
  rival?: { heading: string; body: string; plan: string; rows: { theirs: string; yours: string }[]; note: string };
  // Other companies that sell the same way, when that helps the case.
  market?: { heading: string; body: string; rows: { name: string; price: string; detail: string }[] };
  upside: { heading: string; body: string; basis: string; model: UpsideModel };
  // The creator's side of the deal, in one sentence.
  yourPart: string;
  close: string;
  sources: { label: string; href: string }[];
};

export const CHECKED = "December 6, 2026";

export const creators: Creator[] = [
  {
    handle: "nursingstudybyally",
    first: "Ally",
    name: "Ally, RN",
    platform: "Your NCLEX platform",
    description: "What Pontian would build around Nursing Study by Ally: an NCLEX platform with a question bank, adaptive practice exams and a membership.",
    hero: "Your code PASSWITHALLY sends your followers to Archer Review. Archer keeps them as customers and pays you a commission. We would build you your own NCLEX platform instead, so the students and the monthly revenue are yours.",
    reach: [
      { value: "132.8K", label: "TikTok followers" },
      { value: "$40", label: "Your study guide" },
      { value: "$249", label: "Archer plan your code sells" },
    ],
    today: {
      heading: "Right now you are the middleman.",
      body: "Your followers trust you, so they use your code. Archer sells them a plan for $189 to $249 and keeps them as its customers. You get a commission and one $40 guide sale.",
    },
    story: {
      kind: "street",
      family: "nurse",
      outfits: [{ top: "#5b93c4" }, { top: "#5b93c4" }, { top: "#2f4a78" }, { top: "#7fb0d8" }, { top: "#3d8287" }],
      code: "PASSWITHALLY",
      rival: "Archer Review",
      ticker: "SOLD WITH PASSWITHALLY",
      price: 249,
      labels: ["Archer keeps the customers", "You get a commission"],
      own: { sign: "Your NCLEX platform", ticker: "YOUR MEMBERS", labels: ["They are your students now", "They pay you every month"] },
    },
    yours: {
      heading: "Own the platform instead of promoting one.",
      body: "We would build what your students go to Archer for: a question bank, practice exams, daily questions, live review and tutors, around your guide. They would subscribe to a platform you own, with its own name and you as its founder.",
    },
    build: {
      heading: "Six parts that students reach with one login.",
      body: "Each part is built for the NCLEX and filled with your material. This list is our starting point, and we would change it with you.",
    },
    modules: [
      { name: "NGN question bank", icon: "bank", detail: "Case studies, bow-tie, matrix and select-all items, each with your rationale and scored the way the exam scores them." },
      { name: "Adaptive practice exam", icon: "exam", detail: "85 to 150 items with a five-hour clock, stopping when the result is clear, as the real one does." },
      { name: "Daily five", icon: "daily", detail: "Five questions a day picked from each student's weak areas, with a streak for coming back each day." },
      { name: "Weekly live review", icon: "live", detail: "One group session a week with you, recorded for members who miss it." },
      { name: "Your study guide", icon: "notes", detail: "The notes and the 30-day plan, built into the platform and linked to the questions on each topic." },
      { name: "Tutor network", icon: "tutors", detail: "The tutors you approve, matched to students who need one, with booking and payment on the platform." },
    ],
    demo: {
      kind: "question",
      caption: "A sample question written by Pontian for this page. On the platform every question and explanation is yours.",
      heading: "Try one question.",
      body: "This is a select-all item in the format the NCLEX uses. Answer it and you will see the scoring and the rationale a student would get.",
      rail: ["Home", "Question bank", "Practice exam", "Daily five", "Live review", "Tutors"],
      streak: "Day 6",
      question: {
        topic: "Pharmacology",
        position: "Question 4 of 5",
        stem: "A client is due for a morning dose of digoxin 0.125 mg. Which findings should the nurse report to the provider before giving it?",
        instruction: "Select all that apply.",
        multiple: true,
        choices: [
          { text: "Apical pulse of 52 beats per minute", correct: true },
          { text: "Serum potassium of 3.1 mEq/L", correct: true },
          { text: "Blood pressure of 128/78 mm Hg", correct: false },
          { text: "Seeing yellow halos around lights", correct: true },
          { text: "Urine output of 60 mL per hour", correct: false },
          { text: "Nausea and no appetite since yesterday", correct: true },
        ],
        rationale: "A slow pulse, nausea and yellow halos are early signs of digoxin toxicity, and low potassium makes toxicity more likely. Hold the dose and call the provider. The blood pressure and urine output are within normal limits.",
      },
    },
    rival: {
      heading: "Everything Archer sells them, you could own.",
      body: "The students come because of you. Here is what Archer sells them on its Sure PASS+ plan, next to the same thing on a platform that belongs to you.",
      plan: "Archer Sure PASS+, $249 for 3 months",
      rows: [
        { theirs: "Question bank with standalone and unfolding case studies", yours: "NGN question bank, with your rationales" },
        { theirs: "7 readiness assessments and 4 CAT exams", yours: "Adaptive practice exams and readiness checks" },
        { theirs: "Performance analytics and pass prediction", yours: "Progress by topic and a predicted result" },
        { theirs: "High-yield on-demand content review", yours: "Your study guide and 30-day plan, built in" },
        { theirs: "Video-enhanced rationales", yours: "Your explanations, on video where you record them" },
        { theirs: "Live sessions with Archer nurse educators", yours: "Weekly live review with you" },
        { theirs: "Tutor guidance and group sessions", yours: "Your own tutor network" },
      ],
      note: "The software is the smaller job. The questions are the larger one: Archer lists more than 3,100, and yours would be written by you and the nurses you bring in, using authoring tools we build. Scott wrote his own in the same way.",
    },
    upside: {
      heading: "One sale per student, or a monthly membership.",
      body: "A student buys a guide once. A member pays every month they are studying. Move the sliders to compare the two with your own numbers.",
      basis: "The starting figures are ours: 275 guides a month is about $11,000 at $40, in line with the slower months you described to Sellfy. Change them to your own.",
      model: { kind: "members", students: 275, studentsMax: 800, oneOff: 40, oneOffLabel: "study guide", share: 40, price: 39, months: 3 },
    },
    yourPart: "You are the founder and the face. You write the questions and explanations, and the audience stays yours.",
    close: "Ally, can we show you this on a thirty-minute call?",
    sources: [
      { label: "Sellfy: Ally's story, follower count and sales", href: "https://sellfy.com/blog/how-ally-turned-terrible-tiktoks-into-a-25000-month-selling-nursing-school-notes/" },
      { label: "Nursing Study by Ally store: products and prices", href: "https://nursingstudybyally.sellfy.store/" },
      { label: "Linktree: Archer affiliate link", href: "https://linktr.ee/nursingstudybyally" },
      { label: "Archer Review: plans and prices", href: "https://archerreview.com/" },
      { label: "NCSBN: 2025 NCLEX statistics and exam length", href: "https://ncsbn.org/public-files/2025_NCLEXExamStats_Final.pdf" },
      { label: "Competitor prices, from a published comparison", href: "https://nclexkey.com/resources/uworld-vs-archer-review/" },
      { label: "SimpleNursing price, from a published comparison", href: "https://mocktestprep.com/nclex/compare-uworld-simplenursing/" },
    ],
  },
  {
    handle: "civilgriffin",
    first: "Griffin",
    name: "Griffin Furlong, P.E.",
    platform: "Civil Hub",
    description: "What Pontian would build around Civil Griffin: his courses, practice problems and tools brought into one Civil Hub platform that engineers subscribe to.",
    hero: "You sell 17 guides, courses and tools on Payhip, one download at a time, and the first link in your bio sends followers to someone else's course platform. We would bring everything you have made into one platform you own, and grow it the way we grew Scott Robinson's SAT platform.",
    reach: [
      { value: "116.1K", label: "TikTok followers" },
      { value: "17", label: "Products on Payhip" },
      { value: "1,800+", label: "Orders so far" },
    ],
    today: {
      heading: "Seventeen downloads, each sold on its own.",
      body: "Civil Hub on Payhip has 13 paid products for $8 to $40 and four free ones. An engineer buys a PDF, downloads it, and has no account, no progress and no reason to come back. Meanwhile your first link sends followers to Quest Hub, a course platform that belongs to MIDAS.",
    },
    story: {
      kind: "site",
      family: "engineer",
      outfits: [{ top: "#e0622a", low: "#33435c" }, { top: "#e0622a", low: "#2b3038" }, { top: "#d9541f", low: "#4b5a70" }, { top: "#5f7288", low: "#333c48" }, { top: "#e0622a", low: "#5a5148" }],
      link: "QUEST HUB",
      rival: "Quest Hub",
      tags: ["$18", "$25", "$20", "$40", "$8", "Free"],
      labels: ["17 pieces, each sold on its own", "Your first link sends them here"],
      own: { sign: "Civil Hub", from: "Student", to: "PE", labels: ["Your free tier is the way on", "One monthly plan for all of it"] },
    },
    yours: {
      heading: "Everything you have made, in one system.",
      body: "Your FE problems become a practice bank. Your crash courses become lessons with progress. Your spreadsheets become tools. What you give away now becomes a free tier that leads to a monthly plan, the way Scott's does.",
    },
    build: {
      heading: "Six parts, built from what you already sell.",
      body: "An engineer signs in once and uses all of it. This list is our starting point, and we would change it with you.",
    },
    modules: [
      { name: "FE practice bank", icon: "bank", detail: "Your 115 FE problems and 130+ mechanics problems as questions an engineer answers on screen, each with your worked solution." },
      { name: "Courses", icon: "courses", detail: "The Land Development Crash Course, the Civil 3D modules and the Project Management Master Class as lessons, with a place to resume." },
      { name: "Design tools", icon: "tools", detail: "Your pipe sizing tool, pond calculations and budget template as web tools that members open on real projects." },
      { name: "Career path", icon: "path", detail: "One path from student to intern to EIT to PE, using your internship course, checklists, resume template and PE guide." },
      { name: "Live sessions", icon: "live", detail: "The webinars you now sell for $8 to $10 each, held live for members and kept as recordings." },
      { name: "Free tier", icon: "notes", detail: "The resources you give away today sit behind a free account, so every follower who takes one can be offered a plan." },
    ],
    demo: {
      kind: "question",
      heading: "Try one question.",
      body: "This is how one of your FE problems would look inside the platform. Answer it and you will see the worked solution a member would get.",
      caption: "A sample question written by Pontian for this page. On the platform the problems and solutions are the ones you have already written.",
      rail: ["Home", "FE practice", "Courses", "Tools", "Career path", "Live sessions"],
      streak: "Day 6",
      question: {
        topic: "Structural engineering",
        position: "Question 4 of 5",
        stem: "A simply supported beam spans 20 ft and carries a uniform load of 1.5 kips/ft, including its own weight. The maximum bending moment is most nearly:",
        instruction: "Choose one.",
        multiple: false,
        choices: [
          { text: "37.5 kip-ft", correct: false },
          { text: "60 kip-ft", correct: false },
          { text: "75 kip-ft", correct: true },
          { text: "150 kip-ft", correct: false },
        ],
        rationale: "For a simply supported beam under a uniform load, the maximum moment is at midspan: M = wL²/8 = 1.5 × 20² / 8 = 75 kip-ft. 150 kip-ft comes from dividing by 4, and 37.5 kip-ft from dividing by 16.",
      },
    },
    rival: {
      heading: "Where each thing you sell would go.",
      body: "Most of the content already exists. Today each piece is a separate checkout with no login, so you cannot see what a buyer does next or offer them the next thing. Here is the same material in one platform.",
      plan: "On Payhip today",
      rows: [
        { theirs: "115 Civil FE Practice Problems, an $18 PDF", yours: "An FE practice bank with worked solutions and progress" },
        { theirs: "Land Development Crash Course, $25", yours: "A course with lessons, checks and a place to resume" },
        { theirs: "Civil 3D modules and bundle, $25 to $40", yours: "A Civil 3D track inside the same course library" },
        { theirs: "Pipe sizing and pond spreadsheets, $20 each", yours: "Web tools members open on real projects" },
        { theirs: "Internship course, PE guide and checklists", yours: "One career path from student to PE" },
        { theirs: "Webinars, $8 to $10 each", yours: "Live sessions for members, with recordings" },
        { theirs: "Free resume template and mechanics problems", yours: "A free tier that leads to a paid plan" },
      ],
      note: "The software is the smaller job. The larger one is turning PDFs and spreadsheets into lessons, questions and tools, and we would do that with you from the files you already have.",
    },
    market: {
      heading: "Engineers already pay subscriptions for this.",
      body: "Your $18 problem set and $25 courses sit next to products priced like these. None of them has an audience of its own like yours.",
      rows: [
        { name: "PrepFE", price: "$59.99 a month", detail: "500+ FE problems and timed exams" },
        { name: "Civil Engineering Academy", price: "$397 a month", detail: "FE review course with an exam simulator" },
        { name: "Infratech Civil", price: "$199 a year", detail: "All-access Civil 3D courses" },
      ],
    },
    upside: {
      heading: "One download per engineer, or a monthly membership.",
      body: "An engineer buys a download once. A member pays every month they are studying or learning. Move the sliders to compare the two with your own numbers.",
      basis: "We do not know your sales, so the starting figures are placeholders. Change them to your own.",
      model: { kind: "members", students: 80, studentsMax: 400, oneOff: 22, oneOffLabel: "download", share: 40, price: 29, months: 6 },
    },
    yourPart: "You are the founder and the face. The courses, problems and tools you have already made are the starting content, and the audience stays yours.",
    close: "Griffin, can we show you this on a thirty-minute call?",
    sources: [
      { label: "TikTok: @civilgriffin follower count", href: "https://www.tiktok.com/@civilgriffin" },
      { label: "Civil Hub on Payhip: products and prices", href: "https://payhip.com/civilhub" },
      { label: "griffinfurlong.com: Payhip order count", href: "https://www.griffinfurlong.com/resources" },
      { label: "Linktree: the Quest Hub link", href: "https://linktr.ee/griffin.furlong" },
      { label: "MIDAS: Quest Hub", href: "https://www.midasuser.com/en/resource/quest" },
      { label: "PrepFE: prices", href: "https://www.prepfe.com/pricing" },
      { label: "Civil Engineering Academy: FE review course", href: "https://civilfereviewcourse.com/" },
      { label: "Infratech Civil: course prices", href: "https://www.infratechcivil.com/" },
    ],
  },
];

export function findCreator(handle: string) {
  return creators.find((creator) => creator.handle === handle.toLowerCase()) ?? null;
}
