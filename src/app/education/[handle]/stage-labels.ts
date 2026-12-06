export type StageLabels = { product: string; caseModules: string[]; modules: string[] };

// The order the scene positions its chips in: one per labelled point, layout by layout.
// Scott's platform has more slabs than there is room to name, so every other one gets a chip.
export const namedCaseModules = (modules: string[]) => modules.filter((_, index) => index % 2 === 0);

export function stageLabelList(labels: StageLabels) {
  return [labels.product, ...namedCaseModules(labels.caseModules), "SAT", "More exams", "Tutors and creators", ...labels.modules.slice(0, 6)];
}
