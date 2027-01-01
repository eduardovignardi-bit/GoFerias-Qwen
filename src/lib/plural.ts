export function formatarPlural(quantidade: number, singular: string, plural: string): string {
  return quantidade === 1 ? singular : plural;
}
