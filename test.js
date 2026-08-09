const s1 = "ADS CSE VII +CSEVIII + ECOM NB 315";
const s2 = "ADS + ECOM";

function extractSubjectFromSegment(seg) {
  let s = seg.trim();
  s = s.replace(/\s*\([^)]*\)/g, '');                          // strip (NB309), (BKT-2)
  s = s.replace(/\s+(?:LAB|WORKSHOP|TUTORIAL|TUT)\b.*/i, ''); // strip "LAB" and everything after
  s = s.replace(/\s+(?:NB|GA|SKL|LT|GAL|SJ)\s*\d{2,4}[A-Z]?.*/i, ''); // strip room codes
  s = s.replace(/\s+CSE\s*[IVXivx]+/g, '');                   // strip "CSE V", "CSE VI"
  s = s.replace(/\s*\+\s*[A-Z0-9&]+/gi, '');                  // strip "+CSEVIII", "+ ECOM", "+ME"
  s = s.replace(/\s+[A-Z]{2,4}[IVXivx]+[A-Z]*/g, '');         // strip CSEI, CSEII etc.
  s = s.replace(/\s+\d{2,3}[A-Z]?\s*$/, '');                  // strip trailing bare room numbers
  
  return s.trim();
}

console.log('s1:', extractSubjectFromSegment(s1));
console.log('s2:', extractSubjectFromSegment(s2));
