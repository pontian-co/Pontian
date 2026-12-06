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
  { file: "app-home", width: 800, height: 499, name: "Home", detail: "The next lesson, three daily quests and a target score.", alt: "The 1500 Blueprint home screen with a sidebar of every area, a next lesson card, daily quests and current and target scores" },
  { file: "app-bank", width: 800, height: 499, name: "Question Bank", detail: "More than 2,500 questions, with accuracy tracked week by week.", alt: "The Question Bank with Reading and Writing and Math sections and a row of practice analytics" },
  { file: "app-math", width: 800, height: 499, name: "Topics and filters", detail: "A student picks a skill, a difficulty and what they got wrong.", alt: "The Math question bank with difficulty and completion filters above a list of algebra topics" },
  { file: "app-question", width: 800, height: 499, name: "Practice runner", detail: "Laid out like the real digital SAT, with a timer, calculator and reference sheet.", alt: "A math question with four answer choices in an exam-style layout with a timer and calculator" },
  { file: "app-tests", width: 800, height: 465, name: "Full-length tests", detail: "Eight adaptive tests that can be paused and resumed.", alt: "A grid of full-length practice tests, each with a resume button" },
  { file: "app-drills", width: 800, height: 499, name: "Drills", detail: "Short drills for grammar, transitions, reading and math.", alt: "Reading and writing drills such as grammar reasoning, transition prediction and reading comprehension" },
  { file: "app-courses", width: 800, height: 499, name: "Courses", detail: "Video courses, two of them free and the rest on the top plan.", alt: "The Courses page with free Desmos and Reading courses and paid Blueprint courses" },
  { file: "app-calls", width: 800, height: 499, name: "Weekly calls", detail: "A live group session with Scott each week, with a library of recordings.", alt: "The Weekly Calls page showing the next live call, the schedule and a recordings library" },
  { file: "app-duels", width: 800, height: 499, name: "Duels", detail: "Five questions against another student, with a rating for each subject.", alt: "The Duels lobby with subject, topic and difficulty choices and the student's rating" },
  { file: "app-tutors", width: 800, height: 499, name: "Tutor marketplace", detail: "Tutors with verified scores and prices, matched to a student's weak areas.", alt: "The Get a tutor page with tutor cards showing verified SAT scores, hourly prices and subjects" },
  { file: "app-admin", width: 800, height: 499, name: "Admin panel", detail: "Where Scott's team writes questions, publishes courses and manages students.", alt: "The admin panel's question bank editor with filters and a list of questions" },
];
