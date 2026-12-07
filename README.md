# CelGrade LM

<p align="center">
  <img src="web/brand-original.png" alt="Identidade visual do CelGrade LM, com jasmim" width="390">
</p>

<p align="center"><strong>Menos conflitos. Mais possibilidades.</strong></p>
<p align="center">Planejamento de horários acadêmicos em um aplicativo desktop, com geração assistida de grades e controle local dos dados.</p>

<p align="center">
  <a href="https://github.com/LuuizV/CelGrade-LM-Releases/releases/latest"><img src="https://img.shields.io/github/v/release/LuuizV/CelGrade-LM-Releases?label=vers%C3%A3o" alt="Última versão publicada"></a>
  <img src="https://img.shields.io/badge/plataforma-Windows%20x64-135F49" alt="Windows x64">
  <img src="https://img.shields.io/badge/dados-locais-135F49" alt="Dados locais">
  <img src="https://img.shields.io/badge/solver-CP--SAT-135F49" alt="Solucionador CP-SAT">
</p>

<p align="center">
  <a href="https://github.com/LuuizV/CelGrade-LM-Releases/releases/latest"><strong>Baixar para Windows</strong></a> ·
  <a href="https://github.com/LuuizV/CelGrade-LM/tree/f71397bb54331c7809849409b513150185f5ade8">Código da versão 1.7.3</a> ·
  <a href="https://github.com/LuuizV/CelGrade-LM-Releases/releases">Histórico de versões</a>
</p>

## O projeto

Montar um quadro de horários acadêmicos exige conciliar disponibilidades de professores, salas, turmas, cargas semanais e necessidades dos estudantes. Alterar uma aula pode gerar conflitos em outra parte da grade e comprometer a combinação de disciplinas de um formando.

O **CelGrade LM** foi desenvolvido para apoiar esse processo: reúne cadastros em um único ambiente, gera alternativas de horários, identifica incompatibilidades e permite que a pessoa responsável revise os resultados antes de adotá-los. O objetivo é **auxiliar a tomada de decisão**, sem substituir a avaliação da coordenação acadêmica.

O aplicativo funciona localmente em **Windows x64**, sem exigir servidor, conta online ou instalação de ferramentas de desenvolvimento. O planejamento pode ser realizado offline; a consulta e o download de atualizações dependem de internet.

## Funcionalidades

| Área | O que o CelGrade LM oferece |
| --- | --- |
| **Planejamento** | Geração de alternativas por período letivo, com acompanhamento das etapas, cancelamento da busca e apresentação de resultados validados. |
| **Cadastros** | Salas e módulos, professores, disciplinas com códigos, turmas, ofertas, períodos letivos e formandos. Busca e ordenação nos cadastros. |
| **Disponibilidade** | Horários dos docentes por turno, disponibilidade matutina de salas, locais preferenciais ou definidos por oferta e revisão da capacidade semanal. |
| **Ofertas** | Aulas teóricas e práticas, um ou dois professores, salas e laboratórios, turmas e cargas semanais. |
| **Práticas** | Divisão em P1 e P2, rodízios entre ofertas compatíveis e possibilidade de alocar práticas à tarde. |
| **Formandos** | Análise da compatibilidade entre ofertas das disciplinas necessárias, considerando as sessões práticas quando aplicável. |
| **Revisão manual** | Arraste de aulas, movimentação conjunta de práticas, troca de sala, cadeados, desfazer e avisos sobre conflitos e impacto nos formandos. |
| **Alternativas** | Comparação, renomeação e exclusão de grades; preservação de alternativas e prevenção de duplicatas. |
| **Diagnóstico** | Indicação de conflitos, cargas incompletas, déficit de blocos, ofertas incompatíveis e possíveis impedimentos por cadeados, conforme o resultado da busca. |
| **Exportação** | PDF e Word (DOCX editável), por turma, professor ou formando, com horários, disciplinas, professores e locais. |
| **Proteção dos dados** | Banco SQLite local, backup JSON e histórico de até 30 estados anteriores a salvamentos. |
| **Atualizações** | Consulta e instalação consentida de novas versões, com backup prévio à atualização. |

## Regras de planejamento

A geração utiliza blocos de dois períodos e considera as restrições cadastradas.

| Turno | Horário | Intervalo |
| --- | --- | --- |
| Matutino | 07h30–12h40 | 09h10–09h20 |
| Vespertino | 13h00–18h20 | 16h30–16h40 |

A geração abrange segunda a sexta-feira, com seis posições de aula por turno. O matutino utiliza períodos de 50 minutos; o vespertino segue sua tabela própria de horários. A coluna de sábado nos documentos é destinada à apresentação e não amplia os dias de geração.

- Todos os blocos teóricos de uma mesma oferta devem ocorrer em dias diferentes e terminar antes da primeira prática.
- São consideradas a disponibilidade e a ocupação de todos os professores associados à oferta.
- Professores e salas não podem estar ocupados por duas aulas simultâneas no mesmo turno. A disponibilidade das salas é verificada no matutino; no vespertino, são consideradas disponíveis.
- A turma não pode ter aulas simultâneas, salvo práticas divididas compatíveis.
- Aulas fixadas com cadeado são respeitadas na geração de novas alternativas; incompatibilidades podem impedir a busca.
- A carga semanal é informada em períodos, não em horas semestrais.

### Aulas práticas e rodízios

A oferta matutina permite definir a carga teórica e a carga prática **por aluno**. Quando a turma é dividida, cada sessão P1 e P2 ocupa um bloco de dois períodos (100 minutos no matutino), totalizando quatro períodos práticos ministrados pelo docente. As duas sessões podem ocorrer no mesmo dia, em blocos diferentes.

Práticas compatíveis de disciplinas distintas podem compartilhar um horário na mesma turma, respeitando as restrições de professores, salas e identificação das sessões. Rodízios obrigatórios vinculam duas ofertas e exigem P1 com P1 e P2 com P2 em blocos consecutivos do mesmo dia. As práticas também podem ser direcionadas ao turno vespertino. A distribuição efetiva dos estudantes entre as metades da turma permanece sob responsabilidade da coordenação.

## Instalação

1. Acesse a página de [versões oficiais](https://github.com/LuuizV/CelGrade-LM-Releases/releases/latest).
2. Baixe o arquivo **`CelGrade-LM-Setup-<versão>.exe`** na seção Assets.
3. Execute o instalador no Windows x64.
4. Abra o CelGrade LM pelo atalho criado e cadastre os dados ou restaure um backup existente.

O instalador inclui o ambiente necessário ao funcionamento do aplicativo, inclusive o solucionador de horários. Não é necessário instalar Node.js, Python ou SQLite separadamente.

> **Segurança:** o instalador ainda não possui assinatura digital Authenticode. O Windows pode apresentar um aviso de editor desconhecido. Confira a procedência do arquivo e siga as práticas de segurança da sua instituição. Não desative as proteções do Windows.

Antes de atualizar, exporte um backup JSON externo. Os cadastros ficam em um diretório de dados separado dos arquivos do programa. Para migrações de versões antigas, consulte o [repositório de downloads](https://github.com/LuuizV/CelGrade-LM-Releases).

## Primeiros passos

1. Cadastre ou selecione o **período letivo**.
2. Informe **salas e professores**, incluindo suas disponibilidades.
3. Cadastre **disciplinas e turmas**.
4. Crie as **ofertas**, associando disciplina, docentes, período, carga semanal e turma ou sala, conforme o turno.
5. Configure práticas e rodízios, quando necessários.
6. Cadastre os **formandos** e as disciplinas que precisam cursar.
7. Gere alternativas no **Quadro de horários**, revise o diagnóstico, compare os resultados e ajuste ou fixe aulas.
8. Utilize **Salvar PDF** ou **Salvar Word** para exportar a visualização selecionada e mantenha uma cópia externa do backup JSON.

## Tecnologias e desenvolvimento

| Camada | Tecnologia |
| --- | --- |
| Aplicativo desktop | Electron |
| Linguagem e regras de negócio | TypeScript |
| Interface | HTML, CSS e JavaScript compilado |
| Solucionador desktop | Python e Google OR-Tools (CP-SAT) |
| Persistência | SQLite local (`node:sqlite`) |
| Exportações | Impressão Electron para PDF e OOXML para DOCX |
| Atualização e instalador | `electron-updater`, NSIS e `electron-builder` |
| Testes | Node.js Test Runner, JSDOM e testes de integração e interface Electron |

O motor **CP-SAT** utiliza programação por restrições para buscar horários que respeitem as condições obrigatórias e melhorar os resultados segundo critérios como atendimento dos formandos e ocupação da grade. O solucionador é executado em um processo local separado. As alternativas passam por validação antes de serem salvas. O núcleo TypeScript também contém um gerador heurístico utilizado nos cenários previstos pelo projeto.

### Executar a versão publicada a partir do código

A versão estável de referência desta documentação é a **1.7.3**. O código correspondente está no [commit utilizado na publicação](https://github.com/LuuizV/CelGrade-LM/tree/f71397bb54331c7809849409b513150185f5ade8); a branch principal ainda contém uma base anterior do aplicativo.

Em Windows x64, com Node.js 24, npm e Python 3.12:

```powershell
git clone https://github.com/LuuizV/CelGrade-LM.git
cd CelGrade-LM
git checkout f71397bb54331c7809849409b513150185f5ade8
npm ci
python -m pip install -r solver/requirements.txt
npm run build:solver
npm test
npm run test:solver
npm start
```

Para gerar o instalador:

```powershell
npm run package:win
```

Os comandos de desenvolvimento podem baixar dependências. Os testes utilizam dados sintéticos; não é necessário fornecer cadastros acadêmicos reais.

## Dados, privacidade e recuperação

Os cadastros e as grades ficam em `celgrade.sqlite`, na pasta de dados do usuário. Não existe sincronização de cadastros por um serviço remoto. O aplicativo consulta o GitHub para verificar novas versões.

O histórico interno permite recuperar até 30 estados anteriores, mas está no mesmo banco e **não substitui backup externo**. Utilize **Dados e backup → Exportar backup JSON**. A compatibilidade com registros anteriores é uma preocupação do desenvolvimento; atualizações não devem exigir recadastro ou novo salvamento de registros válidos.

Não publique backups, bancos SQLite ou capturas contendo informações pessoais de professores e estudantes em issues ou repositórios.

## Escopo e limitações

O tempo de busca é limitado. Uma busca inconclusiva não equivale a uma prova de inviabilidade. O aplicativo pode indicar conflitos e restrições que impedem a geração, mas não garante encontrar uma grade em toda situação viável nem atingir a melhor solução global.

A análise de formandos verifica compatibilidade de horários, não matrícula, vagas, pré-requisitos ou conclusão do curso. Não há gestão de capacidade de salas, feriados, alternância quinzenal, turno noturno ou sincronização simultânea entre computadores.

As alternativas e os documentos exportados devem ser revisados pelo responsável pelo planejamento antes da adoção institucional.

## Projeto e documentação

- **Código-fonte da versão 1.7.3:** [repositório e revisão correspondente](https://github.com/LuuizV/CelGrade-LM/tree/f71397bb54331c7809849409b513150185f5ade8).
- **Instaladores e versões oficiais:** [CelGrade-LM-Releases](https://github.com/LuuizV/CelGrade-LM-Releases).
- **Histórico de mudanças:** [CHANGELOG.md](https://github.com/LuuizV/CelGrade-LM/blob/f71397bb54331c7809849409b513150185f5ade8/CHANGELOG.md) e [changelog.json](https://github.com/LuuizV/CelGrade-LM/blob/f71397bb54331c7809849409b513150185f5ade8/changelog.json).
- **Documentação complementar:** [Guia de uso](https://github.com/LuuizV/CelGrade-LM/blob/f71397bb54331c7809849409b513150185f5ade8/docs/GUIA-DE-USO.md), [Arquitetura](https://github.com/LuuizV/CelGrade-LM/blob/f71397bb54331c7809849409b513150185f5ade8/docs/ARQUITETURA.md) e [Atualizações](https://github.com/LuuizV/CelGrade-LM/blob/f71397bb54331c7809849409b513150185f5ade8/ATUALIZACOES.md). Alguns trechos desses documentos correspondem a etapas anteriores do projeto.
- **Suporte:** [Issues](https://github.com/LuuizV/CelGrade-LM/issues).

## Autoria

Desenvolvido por **Luiz Vicente Gomes Jirardi** e **Marcus Vinicius Magalhães França Filho**, estudantes de Ciência da Computação da Universidade Estadual do Sudoeste da Bahia (UESB).

O projeto foi idealizado e desenvolvido com o incentivo do professor **Roque Mendes Prado Trindade**, no âmbito da disciplina de Análise de Algoritmos.

A identidade visual do jasmim integra a homenagem do projeto à Celina.

## Licenciamento

Este repositório ainda não possui um arquivo de licença de software próprio. A disponibilidade pública do código não constitui, por si só, autorização geral de uso, modificação ou redistribuição por terceiros. As dependências possuem suas respectivas licenças.
