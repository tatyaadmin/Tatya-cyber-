// Decides whether a chat message is an explicit request for a file (shared by the browser and the server).
const wantsFile = (text, hasFiles) => {
  const t = String(text || '').trim();
  if (/^(how|what|why|when|where|which|who|is|are|does|do|should)\b/i.test(t) || /\b(explain|difference between|meaning of)\b/i.test(t)) return false;
  const EXT = 'html|css|js|json|py|csv|svg|xml|ya?ml|sql|md|ts|tsx|jsx|txt|php';
  const make = /\b(give|create|generate|make|write|provide|send|export|produce|build|save|need|want|get|prepare|download)\b/i;
  const noun = new RegExp('\\b(files?|scripts?|stylesheets?|zip|archive|downloadable|(' + EXT + '|python|javascript|typescript|markdown)\\s+(file|document|script)|\\.(' + EXT + '))\\b', 'i');
  if (make.test(t) && noun.test(t)) return true;
  return !!hasFiles && /\b(modify|change|update|edit|fix|add|remove|improve|refactor|rename|convert|redo|adjust)\b/i.test(t)
    && new RegExp('\\b(files?|it|this|that|the (html|css|js|json|py|script|page|code)|\\.(' + EXT + '))\\b', 'i').test(t);
};
