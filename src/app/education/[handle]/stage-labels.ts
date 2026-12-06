export type StageLabels = { product: string; caseModules: string[]; modules: string[] };

// The order the scene positions its chips in: one per labelled point, layout by layout.
export function stageLabelList(labels: StageLabels) {
  return [labels.product, ...labels.caseModules.slice(0, 6), "SAT", "More exams", "Tutors and creators", ...labels.modules.slice(0, 6)];
}
