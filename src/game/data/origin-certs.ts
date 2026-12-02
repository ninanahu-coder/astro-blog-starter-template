// 各出身开局就有的证书或学历（v119）。单独放在数据层：出身表（core/character.ts）和生涯里程碑（core/tally.ts）都要用，放在这里不会绕成循环引用。
// 留学生带英语：申请学生签证时就交过英语成绩（visas.ts 的 startIelts 6 已经够 TAFE 和本科的门槛），不该先上语言班才能读正课。
export const ORIGIN_CERTS: Record<string, string[]> = { student: ['english'] };
