/** 人を表す語。物事が主語の文(無生物主語)と、「夢は〜することだ」の文を見分けるのに使う */
const PEOPLE: ReadonlySet<string> = new Set(
  (
    'i me you he him she her we us they them who whom someone somebody anyone anybody everyone ' +
    'everybody nobody one man men woman women boy boys girl girls child children kid kids baby ' +
    'babies people person persons mother father mom dad parent parents brother brothers sister ' +
    'sisters son sons daughter daughters husband wife uncle aunt cousin cousins grandmother ' +
    'grandfather grandparents family friend friends neighbor neighbors student students pupil ' +
    'pupils teacher teachers professor doctor doctors nurse nurses police policeman officer ' +
    'officers soldier soldiers worker workers employee employees boss manager leader leaders king ' +
    'queen president minister lawyer writer author artist singer actor actress player players ' +
    'scientist scientists engineer driver passenger passengers customer customers guest guests ' +
    'visitor visitors tourist tourists citizen citizens resident residents member members adult ' +
    'adults human humans staff crowd audience reader readers voter voters patient patients ' +
    'company government team school'
  ).split(' '),
)

/** 小文字にした語が、人を表すかどうか。表にない語は、物事とみなす */
export const isPerson = (word: string): boolean => PEOPLE.has(word)
