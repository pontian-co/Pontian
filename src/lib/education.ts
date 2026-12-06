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

export type Creator = {
  handle: string;
  first: string;
  name: string;
  platform: string;
  description: string;
  hero: string;
  reach: { value: string; label: string }[];
  today: { heading: string; body: string; product: string };
  yours: { heading: string; body: string };
  build: { heading: string; body: string };
  modules: { name: string; detail: string; icon: ModuleIcon }[];
  demo: Demo;
  // What the creator's audience buys elsewhere today, feature by feature.
  rival?: { heading: string; body: string; plan: string; rows: { theirs: string; yours: string }[]; note: string };
  market: { heading: string; body: string; rows: { name: string; price: string; detail: string }[] };
  upside: { heading: string; body: string; basis: string; model: UpsideModel };
  // The creator's side of the deal, in one sentence.
  yourPart: string;
  close: string;
  sources: { label: string; href: string }[];
};

export const CHECKED = "December 6, 2026";

// The 15 areas of Scott's platform, in the order the story draws them.
export const caseModules = ["Question bank", "Full-length tests", "Drills", "Flashcards", "Courses", "Study planner", "Weekly calls", "Stats", "Duels", "Leaderboard", "Community", "Tutor marketplace", "Tutor dashboard", "Home", "Admin panel"];

export const creators: Creator[] = [
  {
    handle: "nursingstudybyally",
    first: "Ally",
    name: "Ally, RN",
    platform: "Nursing Study by Ally",
    description: "What Pontian would build around Nursing Study by Ally: an NCLEX platform with a question bank, adaptive practice exams and a membership.",
    hero: "You have 132,800 TikTok followers and a $40 study guide. We would build and run an NCLEX platform under your name that students pay for monthly, as we did for Scott Robinson's SAT business. You keep control of it, and we are paid with a minority stake.",
    reach: [
      { value: "132.8K", label: "TikTok followers" },
      { value: "$40", label: "Your study guide" },
      { value: "328,443", label: "NCLEX-RN candidates in 2025" },
    ],
    today: {
      heading: "Each student pays you once.",
      body: "Your study guide sells for $40 and the bundle for $55. After that a student has nothing else to buy from you, so when they want a question bank your link sends them to Archer.",
      product: "$40 study guide",
    },
    yours: {
      heading: "The same kind of platform, built on your notes.",
      body: "Your guide stays at the centre. We add what students currently go elsewhere for: a question bank, practice exams, daily questions, live review with you, and tutors.",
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
      heading: "Archer sells your students the rest of their prep.",
      body: "Your code PASSWITHALLY sends your followers to Archer. Archer pays you a commission, then keeps the customer and the $189 to $249 they spend. The students came for you. Each thing Archer sells them is something we can build under your name.",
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
    market: {
      heading: "Your students already pay for a question bank.",
      body: "They buy your guide for $40, then pay one of these companies several times that.",
      rows: [
        { name: "Archer Review", price: "$189 for 3 months", detail: "Sure PASS: question bank, 4 CAT exams, live review" },
        { name: "UWorld", price: "$139 for 30 days", detail: "Question bank, adaptive tests" },
        { name: "SimpleNursing", price: "$50 to $60 a month", detail: "Videos and 4,000 questions" },
      ],
    },
    upside: {
      heading: "One sale per student, or a monthly membership.",
      body: "A student buys a guide once. A member pays every month they are studying. Move the sliders to compare the two with your own numbers.",
      basis: "The starting figures are ours: 275 guides a month is about $11,000 at $40, in line with the slower months you described to Sellfy. Change them to your own.",
      model: { kind: "members", students: 275, studentsMax: 800, oneOff: 40, oneOffLabel: "study guide", share: 40, price: 39, months: 3 },
    },
    yourPart: "You write the questions and explanations and run the live sessions. The brand and the audience stay yours.",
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
    description: "What Pontian would build around Civil Griffin: Civil Hub as a training platform that civil engineering firms buy per seat for their new engineers.",
    hero: "You have 116,000 TikTok followers, and you already offer firms workshops by quote. We would build Civil Hub into a training platform that firms buy per seat for their new engineers, and run it with you, as we did for Scott Robinson's SAT business. You keep control of it, and we are paid with a minority stake.",
    reach: [
      { value: "116.1K", label: "TikTok followers" },
      { value: "81.7K", label: "Instagram followers" },
      { value: "1,800+", label: "Orders on Payhip" },
    ],
    today: {
      heading: "A firm cannot buy your training without a call.",
      body: "Civil Hub sells 17 downloads for $8 to $40 each, and each engineer buys once. You also train firms, but a manager has to send an inquiry, take a call and wait for a proposal. Nothing lets them put ten new hires on your training this week.",
      product: "$25 crash course",
    },
    yours: {
      heading: "The same kind of platform, built for firms.",
      body: "Engineers follow you because you explain what school left out. Their employers have the same gap with every new hire. Civil Hub would let a firm put its interns and EITs on your training and see who has finished.",
    },
    build: {
      heading: "Six parts, sold to firms by the seat.",
      body: "Engineers can still join on their own. This list is our starting point, and we would change it with you.",
    },
    modules: [
      { name: "Onboarding paths", icon: "path", detail: "Courses in the order a new hire needs them: Civil 3D, grading, stormwater, then plan production. A manager assigns the path on day one." },
      { name: "Manager view", icon: "manager", detail: "Who has finished which course and when they were last active. A firm needs this before it will pay for seats." },
      { name: "Course library", icon: "courses", detail: "Your Civil 3D, land development and project management courses as short lessons, each with a check at the end, plus FE problems for EITs." },
      { name: "Design tools", icon: "tools", detail: "Your pipe sizing and pond spreadsheets as web calculators that members open on real projects." },
      { name: "Live cohorts", icon: "live", detail: "The workshops and EIT cohorts you now sell by quote, scheduled, booked and paid for on the platform." },
      { name: "PDH hours", icon: "credits", detail: "Completed courses logged as PDH hours where a state board accepts them. Texas and North Carolina ask for 15 a year, Florida for 18 every two years." },
    ],
    demo: {
      kind: "team",
      heading: "Try the manager's view.",
      body: "This is what an engineering manager at a firm would see. Pick an engineer to see where they are on the path, then assign the next course.",
      caption: "The firm and its engineers are invented for this page. The course names come from what you already sell.",
      rail: ["Home", "Team", "Paths", "Courses", "Tools", "Cohorts"],
      firm: "Example firm, 5 seats",
      path: "Land development onboarding",
      assign: "Project management basics",
      people: [
        { name: "Maya R.", role: "EIT, second year", active: "today", steps: [true, true, true, true, true, true] },
        { name: "Daniel K.", role: "EIT, first year", active: "yesterday", steps: [true, true, true, true, false, false] },
        { name: "Priya S.", role: "Graduate engineer", active: "today", steps: [true, true, true, false, false, false] },
        { name: "Tom W.", role: "Graduate engineer", active: "3 days ago", steps: [true, false, false, false, false, false] },
        { name: "Jess L.", role: "Summer intern", active: "not yet", steps: [false, false, false, false, false, false] },
      ].map((person) => ({
        ...person,
        steps: ["Civil 3D: surfaces and grading", "Alignments and profiles", "Pipe networks", "Curve number and time of concentration", "Pond sizing and stage-storage", "Plan set and pre-application checklist"].map((name, index) => ({ name, done: person.steps[index] })),
      })),
    },
    rival: {
      heading: "Firms already pay to train new engineers.",
      body: "In July 2026 ACEC reported that 84% of engineering firms have openings they struggle to fill. The engineers they do hire have to become useful quickly, and firms pay for that. We looked for a per-seat product made for onboarding land development engineers and did not find one.",
      plan: "What a firm buys today",
      rows: [
        { theirs: "A 3-day Civil 3D class at $1,445 a person (IMAGINiT)", yours: "Civil 3D taught on land development work, all year, for a monthly seat" },
        { theirs: "LinkedIn Learning for Teams at $379.88 a seat a year, general courses", yours: "Grading, stormwater and plan production taught by a practising P.E." },
        { theirs: "Global eTraining at $225 a learner a year, software tutorials", yours: "Paths in the order a new hire needs them" },
        { theirs: "A senior engineer's time, explaining it again", yours: "A manager view of who has finished what" },
        { theirs: "Your workshops, by inquiry and proposal", yours: "Cohorts booked and paid for on the platform" },
      ],
      note: "The software is the smaller job. The courses are the larger one: you would record them, starting from the ones you already sell, and we would build the paths, checks and manager tools around them.",
    },
    market: {
      heading: "Other teachers already sell to firms this way.",
      body: "Each of these sells training to design or engineering firms by the seat or by the cohort. None of them teaches land development.",
      rows: [
        { name: "BIM Pure", price: "$348 a year, then $108 a user", detail: "Revit training from one creator, with an admin portal. Reports 3,500+ customers" },
        { name: "Black Spectacles", price: "By quote", detail: "Architecture exam prep sold to firms by seat, with group reporting" },
        { name: "Engineering Management Institute", price: "By quote", detail: "Project management cohorts for engineering firms" },
      ],
    },
    upside: {
      heading: "One-off downloads, or firms paying per seat every month.",
      body: "An engineer buys a download once. A firm on a team plan pays for every seat, every month, and adds seats when it hires. Move the sliders to compare.",
      basis: "We do not know your sales, so every starting figure is a placeholder. For scale, LinkedIn Learning charges firms about $32 a seat a month, and a 3-day Civil 3D class costs $1,445 a person.",
      model: { kind: "seats", sales: 80, salesMax: 400, oneOff: 22, firms: 25, firmsMax: 150, seats: 8, seatPrice: 40, members: 150, membersMax: 1000, memberPrice: 25 },
    },
    yourPart: "You record the courses, run the cohorts and stay the engineer firms recognise. The brand and the audience stay yours.",
    close: "Griffin, can we show you this on a thirty-minute call?",
    sources: [
      { label: "TikTok: @civilgriffin follower count", href: "https://www.tiktok.com/@civilgriffin" },
      { label: "griffinfurlong.com: training for firms", href: "https://www.griffinfurlong.com/training" },
      { label: "griffinfurlong.com: Payhip order count", href: "https://www.griffinfurlong.com/resources" },
      { label: "Civil Hub on Payhip: products and prices", href: "https://payhip.com/civilhub" },
      { label: "ACEC: firms with hard-to-fill openings, July 2026", href: "https://engineeringinc.acec.org/blog/engineering-firms-have-more-work-than-people-the-answer-may-not-be-more-engineers/" },
      { label: "IMAGINiT: Civil 3D Essentials class price", href: "https://www.imaginit.com/training/find-a-class-and-enroll/class-schedules/CourseId/2849" },
      { label: "LinkedIn Learning for Teams: price", href: "https://learning.linkedin.com/products/linkedin-learning-for-teams" },
      { label: "Global eTraining: prices", href: "https://www.globaletraining.ca/pricing/" },
      { label: "BIM Pure: firm plans", href: "https://bimpure.com/signup" },
      { label: "Black Spectacles: firm plans", href: "https://blackspectacles.com/firm-pricing" },
      { label: "Engineering Management Institute: cohorts", href: "https://engineeringmanagementinstitute.org/project-management-accelerator/" },
      { label: "NCEES: PDH hours by state board", href: "https://account.ncees.org/cpc/by-board" },
    ],
  },
];

export function findCreator(handle: string) {
  return creators.find((creator) => creator.handle === handle.toLowerCase()) ?? null;
}
