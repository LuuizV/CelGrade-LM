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
  <a href="https://github.com/LuuizV/CelGrade-LM/actions/workflows/windows.yml"><img src="https://github.com/LuuizV/CelGrade-LM/actions/workflows/windows.yml/badge.svg" alt="Workflow de instalação e testes"></a>
</p>

<p align="center">
  <a href="https://github.com/LuuizV/CelGrade-LM-Releases/releases/latest"><strong>Baixar para Windows</strong></a> ·
  <a href="docs/GUIA-DE-USO.md">Guia de uso</a> ·
  <a href="docs/ARQUITETURA.md">Arquitetura</a> ·
  <a href="changelog.json">Histórico de versões</a>
</p>

## O projeto

Montar um quadro de horários acadêmicos exige conciliar disponibilidade de professores, salas, turmas, cargas semanais e necessidades dos estudantes. Alterar uma aula pode gerar conflitos em outra parte da grade e tornar inviável a combinação de disciplinas de um formando.

O **CelGrade LM** foi desenvolvido para apoiar esse processo: reúne cadastros em um único ambiente, propõe alternativas de horários, identifica incompatibilidades e permite que uma pessoa responsável revise o resultado antes de adotá-lo. O objetivo é **auxiliar a tomada de decisão**, não substituir a avaliação da coordenação ou garantir uma solução matematicamente ótima.

O sistema funciona como aplicativo local para **Windows x64**. Não exige servidor, conta online ou instalação de ferramentas de desenvolvimento para quem utiliza o instalador. A consulta de novas versões usa a internet; o planejamento e os cadastros permanecem disponíveis offline.

## Funcionalidades

| Área | O que o CelGrade LM oferece |
| --- | --- |
| **Planejamento** | Geração e comparação de alternativas para um período letivo, com diagnóstico de conflitos e de cargas incompletas. |
| **Cadastros** | Salas, professores, disciplinas, turmas, ofertas de disciplinas, períodos letivos e formandos. |
| **Restrições** | Verificação de disponibilidade e de sobreposição de professores, salas e turmas. |
| **Formandos** | Análise de compatibilidade entre as disciplinas necessárias e os horários das ofertas disponíveis. |
| **Revisão manual** | Movimentação e troca de aulas, escolha de sala, bloqueio de aulas aprovadas e avisos antes de alterações que possam prejudicar formandos. |
| **Alternativas** | Preservação e identificação de opções de grade para comparação. |
| **Exportação** | Exportação em PDF, incluindo indicação de rascunho quando há pendências. |
| **Proteção dos dados** | Banco SQLite local, backup em JSON e histórico de até 30 estados anteriores a salvamentos. |
| **Atualizações** | Verificação de versões e instalação mediante consentimento, com backup prévio à atualização. |

### Aulas práticas pela manhã

No cadastro da oferta, informe as aulas normais e marque **Possui aulas práticas** para definir a carga de laboratório. Cada período tem 50 minutos; quatro práticas divididas representam dois períodos para cada metade da turma. Escolha o laboratório se necessário. Duas práticas de disciplinas diferentes podem ocorrer ao mesmo tempo na mesma turma, desde que ambas sejam divididas, com professores e salas distintos. A coordenação define as metades; os formandos com sessões não identificáveis são sinalizados para revisão. O turno vespertino conserva sua configuração própria.

### Regras principais

- A grade matutina contempla **segunda a sexta**, com **seis aulas de 50 minutos** entre **07h30 e 12h40**, incluindo intervalo de **09h10 a 09h20**. A grade vespertina possui seis horários entre **13h00 e 18h20**, intervalo de **16h30 a 16h40**, disponibilidade própria de professores e sala por oferta, sem vínculo obrigatório com turma.
- Uma sala ou professor não pode receber duas aulas simultâneas no mesmo turno. A turma também não pode ter choque, exceto entre até duas práticas divididas de disciplinas diferentes, com professores e salas distintos.
- A disponibilidade de professores é obrigatória em cada turno; de manhã, também se verifica a disponibilidade das salas. A sala preferencial da turma é uma preferência, e o laboratório indicado para práticas é usado na geração. No vespertino, a sala cadastrada por oferta é utilizada e considerada disponível.
- A carga semanal é expressa em períodos ministrados (50 minutos cada no turno matutino), não em horas semestrais.
- O gerador considera aulas fixadas na alternativa selecionada e busca opções conforme as regras cadastradas.

As restrições e os limites atuais estão detalhados no [guia de uso](docs/GUIA-DE-USO.md).

## Instalação

1. Acesse a página de [versões oficiais](https://github.com/LuuizV/CelGrade-LM-Releases/releases/latest).
2. Baixe o arquivo **`CelGrade-LM-Setup-<versão>.exe`** correspondente à versão publicada.
3. Execute o instalador no **Windows x64**.
4. Abra o **CelGrade LM** pelo atalho criado e comece a cadastrar os dados ou restaurar um backup existente.

> **Atenção:** o instalador atualmente não possui assinatura digital Authenticode, portanto o Windows pode exibir um aviso de editor desconhecido. Confira se o arquivo veio do repositório oficial e siga as práticas de segurança da sua instituição. Não é necessário desativar proteções do Windows.

**Migrando de uma versão antiga?** Faça um backup em **Dados e backup** antes de atualizar. A versão portátil 0.3 exige migração para o instalador; siga as orientações do [repositório de downloads](https://github.com/LuuizV/CelGrade-LM-Releases). Os dados ficam em uma pasta de usuário separada da pasta do programa.

## Primeiros passos

1. Cadastre ou selecione o **período letivo**.
2. Informe **salas e professores** e suas disponibilidades.
3. Cadastre **disciplinas e turmas**.
4. Crie as **ofertas** associando disciplina, professor, período e carga semanal; informe a turma no matutino e a sala no vespertino.
5. Se necessário, cadastre **formandos** e suas disciplinas para analisar compatibilidade de horários.
6. Gere alternativas no **Quadro de horários**, revise os avisos, fixe aulas aprovadas e ajuste a grade.
7. Exporte o PDF e salve um backup externo dos dados.

Para movimentações, critérios de cores, backups, recuperação e resolução de problemas, leia o [Guia de uso](docs/GUIA-DE-USO.md).

## Tecnologias e desenvolvimento

| Camada | Tecnologia |
| --- | --- |
| Aplicativo desktop | Electron |
| Linguagem e regras | TypeScript |
| Interface | HTML, CSS e JavaScript compilado |
| Persistência | SQLite local (`node:sqlite`) |
| Atualização e instalador | `electron-updater` e NSIS via `electron-builder` |
| Testes | Node.js Test Runner e JSDOM |

Para desenvolver, é necessário **Node.js 24** e npm:

```bash
npm ci
npm test
npm start
```

Para gerar o instalador em Windows:

```bash
npm run package:win
```

Os comandos de desenvolvimento podem baixar dependências. O instalador distribuído ao usuário já inclui o necessário para executar o aplicativo.

Consulte a [arquitetura técnica](docs/ARQUITETURA.md), as [orientações para contribuições](CONTRIBUTING.md) e a [documentação de atualizações](ATUALIZACOES.md).

## Dados, privacidade e recuperação

Os cadastros e as grades são armazenados em um arquivo **`celgrade.sqlite`** na pasta de dados do usuário. O sistema não usa um serviço de sincronização de cadastros em nuvem. O aplicativo pode se conectar ao GitHub para consultar novas versões.

O histórico interno mantém até **30 estados anteriores a salvamentos**. Como ele fica no mesmo banco, **não substitui backup externo**. Prefira **Dados e backup → Exportar backup JSON** para cópias de segurança. Um backup pode conter nomes e informações de formandos: não o anexe a issues públicas.

## Escopo e limitações

O gerador utiliza **heurística com busca limitada**: não garante o melhor horário global nem que toda solução viável será encontrada. Ainda não contempla, entre outros pontos, turnos além do matutino e vespertino, feriados, alternância quinzenal, capacidade de salas, matrículas, vagas ou uso simultâneo por vários computadores.

O projeto está em evolução. Resultados e PDFs devem ser conferidos por quem organiza os horários antes de sua adoção institucional. Os testes automatizados não substituem a validação prática no Windows.

## Projeto e documentação

- **Código e desenvolvimento:** [LuuizV/CelGrade-LM](https://github.com/LuuizV/CelGrade-LM)
- **Instaladores e versões oficiais:** [LuuizV/CelGrade-LM-Releases](https://github.com/LuuizV/CelGrade-LM-Releases)
- **Registro de mudanças:** [`changelog.json`](changelog.json), utilizado pelo histórico de versões do aplicativo.
- **Notas de avaliação anteriores:** [`REVISAO-E-TESTES.md`](REVISAO-E-TESTES.md) — documento histórico da etapa 0.3.

**Autoria:** Luiz Jirardi, Marcus Filho.

### Licenciamento

Este repositório ainda **não possui um arquivo de licença de software**. O fato de o código estar visível publicamente no GitHub não significa, por si só, que seu uso, modificação ou redistribuição por terceiros estejam autorizados. Uma licença poderá ser definida pelo responsável pelo projeto.

### Exportação de horários

Use **Salvar PDF** ou **Salvar Word** para exportar a visualização selecionada. O documento A4 em paisagem inclui a grade, coluna de sábado (sem alterar o gerador de segunda a sexta), salas e relação de disciplinas e professores. O DOCX é editável offline, sem alterar a base local.

### Motor CP-SAT no Windows

Para desenvolver ou empacotar a versão desktop, instale Python 3.12 x64 e rode:

```powershell
python -m pip install -r solver/requirements.txt
npm run build:solver
npm run test:solver
npm run package:win
```

O executável do solver é incluído no instalador. No aplicativo, a busca ocorre em
um processo local separado e cada alternativa passa pelo validador antes de ser
salva. O instalador não exige Python no computador de quem usa o CelGrade.
O teste de integração usa dados sintéticos por padrão.
