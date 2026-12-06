// What Pontian built for Scott Robinson, as shown on the education pages and
// the 1500 Blueprint case study. Counts were read from the live platform and
// its repository on the dates given in `CAPTURED` and `COUNTED`.

export const CAPTURED = "December 6, 2026";
export const COUNTED = "December 2, 2026";

export const scottStats = [
  { value: "15", label: "areas in the app, from practice to tutoring" },
  { value: "2,500+", label: "practice questions in the bank" },
  { value: "8", label: "full-length adaptive tests" },
  { value: "12", label: "admin tools his team runs it with" },
  { value: "1,169", label: "code changes shipped since June 2026" },
];

export const scottAreas = [
  { group: "Practise", items: ["Question Bank", "Drills", "Full-Length Tests", "Flashcards"] },
  { group: "Learn", items: ["Home", "Courses", "Study Planner", "Weekly Calls", "Stats"] },
  { group: "Compete", items: ["Duels", "Leaderboard", "Community"] },
  { group: "Get help", items: ["Get a tutor", "Tutor dashboard"] },
  { group: "Run it", items: ["Admin Panel"] },
];

export type ScottScreen = { file: string; width: number; height: number; name: string; detail: string; alt: string };

export const scottScreens: ScottScreen[] = [
  { file: "app-home.jpg", width: 2000, height: 1197, name: "Home", detail: "The next lesson, three daily quests and a target score.", alt: "The 1500 Blueprint home screen with a sidebar of every area, a next lesson card, daily quests and current and target scores" },
  { file: "app-bank.jpg", width: 2000, height: 1199, name: "Question Bank", detail: "More than 2,500 questions, with accuracy tracked week by week.", alt: "The Question Bank with Reading and Writing and Math sections and a chart of weekly practice" },
  { file: "app-question.jpg", width: 2000, height: 1188, name: "Practice test", detail: "A full-length test question, laid out like the real digital SAT with a timer and annotation tools.", alt: "A reading question in a timed practice test, with the passage on the left and four answer choices on the right" },
  { file: "app-tests.jpg", width: 2000, height: 1191, name: "Full-length tests", detail: "Eight adaptive tests that can be paused, resumed and retaken.", alt: "A grid of full-length practice tests with resume and retake buttons and best scores" },
  { file: "app-courses.jpg", width: 2000, height: 1188, name: "Courses", detail: "Video courses, two of them free and the rest on the top plan.", alt: "The Courses page with free Desmos and Reading courses and paid Blueprint courses" },
  { file: "app-calls.jpg", width: 2000, height: 1194, name: "Weekly calls", detail: "A live group session with Scott each week, with a library of recordings.", alt: "The Weekly Calls page showing the next live call, the schedule and a recordings library" },
  { file: "app-duels.jpg", width: 2000, height: 1195, name: "Duels", detail: "Five questions against another student or a bot, with a rating for each subject.", alt: "The Duels lobby with subject, topic and difficulty choices, a list of bots and the student's rating" },
  { file: "app-tutors.png", width: 800, height: 499, name: "Tutor marketplace", detail: "Tutors with verified scores and prices, matched to a student's weak areas.", alt: "The Get a tutor page with tutor cards showing verified SAT scores, hourly prices and subjects" },
  { file: "app-admin.jpg", width: 2000, height: 1190, name: "Admin panel", detail: "Twelve tools for Scott's team. This one tracks every student's weekly league.", alt: "The admin panel's leaderboard tab, listing students by weekly points with their names hidden" },
];
