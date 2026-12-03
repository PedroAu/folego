# Banco privado e recuperação

FIN-PESSOAL-3 implementa o banco D1 no mesmo Site privado, sem alterar o endereço ou liberar visitantes. O Sites controla o login ChatGPT; os dados são vinculados ao ID autenticado, estável dentro deste Site. Email, localStorage, parâmetros e tokens de serviço não autenticam o proprietário no backend.

## Uso

1. Abra o app nos aparelhos e entre com a mesma conta.
2. Em Dados e ajustes, confira a versão sincronizada. Um salvamento só mostra confirmação após resposta do banco.
3. Na primeira migração, confira as quantidades antes de importar a cópia do aparelho. A origem local é preservada. Se a nuvem já tiver registros, a importação JSON mostra a substituição explicitamente.
4. Em conflito, exporte a tentativa pendente e use Carregar versão da nuvem. O app também arquiva a operação no aparelho antes de limpar a tentativa. Não há fusão automática de dívidas e pagamentos.
5. Histórico de versões mostra as últimas 50 revisões, incluindo a atual. Restaurar cria uma nova versão. A leitura do histórico transfere metadados e contagens, evitando carregar todos os snapshots no Worker.

## Operação e consistência

- `GET /api/cloud/snapshot`: identidade autenticada, revisão e estado, ou revisão zero sem estado.
- `PUT /api/cloud/snapshot`: estado validado, revisão esperada, UUID persistido, identidade esperada e motivo save/migration/import.
- `GET /api/cloud/history`: metadados das versões do próprio usuário.
- `POST /api/cloud/restore`: revisão esperada, versão a recuperar, UUID e identidade esperada.
- `GET /api/cloud/health`: readiness de três tabelas, sem dados financeiros ou identidade.

As precondições de identidade e revisão impedem substituição por sessão trocada ou cliente desatualizado. `expectedUserId` nunca concede acesso: o servidor compara esse campo com a autenticação do Sites. O batch D1 grava estado, recibo, histórico e retenção na mesma transação. Retry do mesmo UUID e conteúdo retorna a mesma versão; uso incompatível é recusado. Recibos sem snapshot permanecem para impedir efeitos duplicados mesmo após a remoção de uma versão antiga.

Os registros continuam no formato State v1, com centavos inteiros e validação do domínio. Metadados de conexões antigas não habilitam bancos. O app publicado mantém a importação bancária desativada até ativação do provedor e consentimento.

## Limites e privacidade

Requests de gravação têm limite de 1 MiB UTF-8. Uma origem maior não é apagada quando a nuvem recusa a operação. O histórico mantém 50 versões no mesmo D1; não é uma cópia independente de todo o banco. Exporte JSON para guardar uma cópia externa. Não há criptografia própria para JSON ou cache local.

Sem conexão, a cópia confirmada é legível, e o app preserva a operação pendente antes de enviá-la. Repetir sincronização reusa a mesma operação, inclusive para restauração. A demonstração permanece em sessionStorage e não grava dados na nuvem.

## Validação

`npm run cli:cloud -- smoke` usa SQLite temporário com o schema gerado, sem dados reais. A suíte backend testa identidade, CAS concorrente, idempotência, retenção, restauração, rollback, tamanho e CSRF. A suíte de navegador usa D1 local e autenticação sintética loopback, com dois contextos e WebKit.

Migrations locais e hospedadas são independentes. A publicação só é confirmada por resultado nativo Sites; o health verifica o D1 hospedado sem criar registros. Tokens de serviço não fornecem identidade de usuário para os endpoints de dados.
