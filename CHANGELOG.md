# Histórico de mudanças

O histórico completo exibido no aplicativo está em [changelog.json](changelog.json).

## 1.7.4 — Diagnóstico de aulas fixadas

- Identificação das aulas incompatíveis com sala, divisão prática ou carga cadastrada, com orientações para corrigir.
- Diagnóstico de geração persistente até o fechamento do aviso, sem alteração das regras de geração.

## 1.7.3 — Distribuição teórica e professores duplos

### Corrigido
- Blocos teóricos da mesma oferta devem ocorrer em dias diferentes na geração e na edição; práticas mantêm suas regras.
- O gerador e a validação consideram disponibilidade e conflitos de todos os professores da oferta.

## 1.7.2 — Preferência por blocos teóricos separados

### Corrigido
- O gerador prefere separar blocos teóricos da mesma oferta, com possibilidade de horários consecutivos. Práticas e a edição manual aceitam blocos consecutivos.

## 1.7.1 — Blocos da mesma oferta

### Corrigido
- O gerador e a edição impedem quatro aulas consecutivas da mesma oferta para o mesmo grupo de alunos.

## 1.7.0 — Ordem das aulas e movimentos da grade

### Adicionado
- Ação para mover P1 e P2 juntas e desfazer com um clique.

### Melhorado
- Rolagem com a rodinha do mouse durante o arraste.
- A teoria de cada oferta precisa terminar antes da primeira prática.

## 1.6.1 — Compatibilidade de dados e legibilidade

- Compatibilidade de práticas divididas antigas sem regravar ofertas ou grades existentes.
- Retirada de interpretação nominal de salas e exemplos embutidos; período inicial dinâmico.
- Centralização individual de práticas no PDF e fontes maiores no PDF e Word.

## 1.6.0 — Carga prática por aluno e revisão do quadro

- Busca de disciplinas nos formandos e fechamento de janelas pelo ×.
- Carga prática por aluno, avisos por oferta, cores no quadro e centralização do PDF.

## 1.5.1 — Regras de práticas e rodízios

- P1 e P2 exigem dois períodos de 50 minutos cada.
- Rodízios obrigatórios vinculam ofertas e exigem blocos consecutivos no mesmo dia.
- A visão do semestre indica pendências de regras práticas.

## 1.5.0 — Visão do semestre

### Adicionado
- Resumo do semestre e revisão da disponibilidade de professores por turno, com filtro e atalhos para os cadastros.

## 1.4.1 — Diagnóstico de geração

### Melhorado
- A busca mostra déficits de blocos, ofertas em conflito ou o efeito dos cadeados quando a grade é inviável.
- O diagnóstico permanece disponível até ser fechado.

## 1.4.0 — Práticas por bloco e turno

### Adicionado
- Opção para forçar somente as aulas práticas no turno vespertino.

### Corrigido
- P1 e P2 ficam em blocos duplos diferentes. Práticas simultâneas da mesma turma usam a mesma identificação de sessão.

## 1.3.0 — Rodízio de práticas e revisão das ofertas

- Práticas simultâneas da mesma turma usam subgrupos complementares e preservam a adjacência.
- O PDF identifica disciplinas e laboratórios em horários compartilhados, aproveita o espaço da página e omite o nome da alternativa.
- A exclusão permite revisar as alternativas inteiras e os vínculos afetados antes de confirmar.
- Os seletores pesquisáveis abrem sobre o formulário e o destaque de foco acompanha a borda do campo.

## 1.2.2 — Exportação PDF e práticas adjacentes

### Melhorado
- PDF em A4 com períodos proporcionais, práticas simultâneas compactas e legenda identificada.

### Corrigido
- Inclui a geração em blocos duplos com exceção para práticas divididas adjacentes.

## 1.2.1 — Práticas divididas adjacentes

### Corrigido
- Permite períodos avulsos em práticas divididas quando P1 e P2 são adjacentes.

## 1.2.0 — Geração em blocos duplos

### Melhorado
- Aulas geradas exclusivamente em pares de períodos. A busca informa cargas ímpares e aulas avulsas fixadas.

## 1.1.0 — Locais indefinidos e busca nos cadastros

### Adicionado
- Geração de ofertas sem sala ou laboratório definido e aviso no quadro.
- Busca nas abas Salas, Disciplinas e Turmas / etapas.

## 1.0.2 — Desbloqueio após gerar grades

### Corrigido
- Botões de atualização e demais controles restaurados ao encerrar a busca.
- Aviso de resultado único, dispensável e temporário.

## 1.0.1 — Seletores de ofertas

### Corrigido
- Removida a duplicação visual dos seletores no formulário de ofertas.

## 1.0.0 — Geração de grades e melhorias no cadastro

### Adicionado
- Geração com CP-SAT e exibição da primeira grade validada enquanto a busca por melhorias continua.
- Segundo professor opcional por oferta, exibido no quadro e nas exportações.

### Melhorado
- Busca e ordem alfabética nos seletores de ofertas.
- Ordenação lembrada por aba em Ofertas, Turmas e Salas.
- Caixas de marcação alinhadas no formulário e acompanhamento da geração com etapas, temporizador e cancelamento.

## 0.10.2 — Refinamento de exportação

### Melhorado
- Células compactas em PDF e Word; identificação da prática em linha própria, sem redundância de modalidade no nome abreviado.

## 0.10.1 — Exportação institucional

### Adicionado
- Exportação Word editável e local, por turma, professor ou formando.

### Melhorado
- PDF em paisagem com células brancas, sábado, blocos mesclados e relação de disciplinas.
- Jasmim transparente no cabeçalho e controles Salvar PDF e Salvar Word.

## 0.10.0 — Aulas práticas matutinas

### Adicionado
- Carga normal e prática, laboratório e divisão de turma por oferta matutina.
- Sessões práticas simultâneas com controle de professores, salas e turma.

### Melhorado
- Carga por tipo e seleção de sessão para formandos.
- Edição individual de aulas, quadro e PDF com práticas simultâneas.
- Compatibilidade com dados anteriores e aviso de impacto ao editar ofertas.
- Ícone de jasmim multirresolução para Windows.
