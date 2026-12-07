const no = () => { throw new Error('Sistema de arquivos indisponível na demonstração'); };
export default { existsSync: () => false, mkdirSync: () => {}, readdirSync: () => [], statSync: no, unlinkSync: no };
