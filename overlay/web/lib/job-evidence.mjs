// Evidence is extracted from source text, never generated from a role name.
const dictionary = {
  Python: ['Python'], SQL: ['SQL', 'PostgreSQL', 'MySQL'], JavaScript: ['JavaScript'], TypeScript: ['TypeScript'],
  Java: ['Java'], 'C++': ['C++'], 'C#': ['C#'], Go: ['Golang'], Rust: ['Rust'], Scala: ['Scala'],
  PyTorch: ['PyTorch'], TensorFlow: ['TensorFlow'], 'scikit-learn': ['scikit-learn', 'sklearn'],
  'Hugging Face': ['Hugging Face'], Transformers: ['transformers'], LLMs: ['LLM', 'LLMs', 'large language models'],
  RAG: ['RAG', 'retrieval augmented generation', 'retrieval-augmented generation'],
  LangChain: ['LangChain'], LangGraph: ['LangGraph'], LlamaIndex: ['LlamaIndex'],
  'Model evaluation': ['model evaluation', 'evals', 'LLM evaluation'], 'Fine tuning': ['fine-tuning', 'fine tuning'],
  'Machine learning': ['machine learning'], 'Deep learning': ['deep learning'], NLP: ['NLP', 'natural language processing'],
  'Computer vision': ['computer vision'], MLOps: ['MLOps'], MLflow: ['MLflow'], Kubeflow: ['Kubeflow'],
  Docker: ['Docker'], Kubernetes: ['Kubernetes', 'K8s'], AWS: ['AWS', 'Amazon Web Services'], Azure: ['Azure'],
  GCP: ['GCP', 'Google Cloud'], Terraform: ['Terraform'], 'CI/CD': ['CI/CD', 'CI / CD'], Git: ['Git'],
  Spark: ['Apache Spark', 'PySpark'], Databricks: ['Databricks'], Snowflake: ['Snowflake'], Airflow: ['Airflow'],
  Kafka: ['Kafka'], dbt: ['dbt'], 'Power BI': ['Power BI'], Tableau: ['Tableau'], Excel: ['Excel'],
  FastAPI: ['FastAPI'], Django: ['Django'], Flask: ['Flask'], React: ['React'], 'Node.js': ['Node.js', 'NodeJS'],
  MongoDB: ['MongoDB'], Redis: ['Redis'], Pinecone: ['Pinecone'], FAISS: ['FAISS'], Qdrant: ['Qdrant'],
};
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const cleanCopy = value => String(value ?? '').replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ').trim();
export function extractSkills(text) {
  const source = String(text ?? '');
  return Object.entries(dictionary).flatMap(([name, terms]) => {
    const flags = ['React', 'Excel', 'Transformers'].includes(name) ? 'u' : 'iu';
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.map(escape).join('|')})(?![\\p{L}\\p{N}])`, flags);
    const hit = re.exec(source);
    if (!hit) return [];
    const start = Math.max(0, source.lastIndexOf('\n', hit.index) + 1, hit.index - 90);
    const end = Math.min(source.length, source.indexOf('\n', hit.index) === -1 ? source.length : source.indexOf('\n', hit.index), hit.index + hit[0].length + 150);
    return [{ name, quote: cleanCopy(source.slice(start, end)) }];
  });
}
export function explicitSeniority(title) {
  const value = String(title ?? '');
  if (/\b(intern|internship|apprentice)\b/i.test(value)) return 'Intern';
  if (/\b(chief|vp|vice president|director|head of)\b/i.test(value)) return 'Director / Executive';
  if (/\b(lead|manager|staff|principal|architect)\b/i.test(value)) return 'Lead / Staff';
  if (/\b(senior|sr\.?|snr)\b/i.test(value)) return 'Senior';
  if (/\b(junior|jr\.?|entry[ -]level|graduate|associate)\b/i.test(value)) return 'Entry';
  if (/\b(mid[ -]level|intermediate|engineer ii|engineer 2)\b/i.test(value)) return 'Mid';
  return 'Not stated';
}
export function archivedJd(report, { JD_HEADING_RE, NEXT_REPORT_SECTION_RE }) {
  const body = String(report ?? '');
  const heading = JD_HEADING_RE.exec(body);
  if (!heading) return '';
  const rest = body.slice(heading.index + heading[0].length);
  const next = rest.search(NEXT_REPORT_SECTION_RE);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}
export function shortVerdict(report) {
  const section = String(report ?? '').match(/^## (?:Verdict|Summary|Executive summary)[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/mi)?.[1];
  if (!section) return '';
  const text = cleanCopy(section.replace(/\*\*|__/g, '').replace(/`/g, ''));
  if (text.length <= 330) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [];
  let excerpt = '';
  for (const sentence of sentences) {
    if ((excerpt + sentence).trim().length > 330) break;
    excerpt += sentence;
  }
  return excerpt.trim() || `${text.slice(0, 327).replace(/\s+\S*$/, '')}…`;
}
export function stageFor(status, inbox = false) {
  if (inbox) return 'Inbox';
  const s = String(status ?? '').toLowerCase();
  if (/hired/.test(s)) return 'Hired';
  if (/offer/.test(s)) return 'Offer';
  if (/interview|assessment/.test(s)) return 'Interview';
  if (/respond/.test(s)) return 'Responded';
  if (/applied/.test(s)) return 'Applied';
  if (/reject|discard/.test(s)) return 'Rejected';
  if (/skip|withdraw|expired|closed/.test(s)) return 'Closed';
  if (/evaluated|shortlist|ready/.test(s)) return 'Evaluated';
  return 'Other';
}
