import { describe, expect, it } from 'vitest';
import { bashContext, bashDecision, bashVerdict } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

// Every line here is judged as text; none is run.
const REASON = 'This deletes data that git cannot bring back. Confirm with the user.';

const DELETING = [
  'terraform destroy',
  'terraform -chdir=environments/production destroy -auto-approve',
  'terraform apply -destroy',
  'tofu destroy',
  'pulumi destroy --yes',
  'cdk destroy MyStack',
  'kubectl delete namespace staging',
  'kubectl delete ns/staging',
  'kubectl --context prod delete pvc data-0',
  'kubectl delete pod,pv data',
  'kubectl -n my-ns delete pod,svc --all',
  'helm uninstall happy-panda',
  'docker system prune -af',
  'docker volume rm hello',
  'docker volume prune',
  'docker compose down -v',
  'docker compose -f compose.yaml down --remove-orphans --volumes',
  'docker-compose down -v',
  'dropdb demo',
  'psql -c "DROP DATABASE demo"',
  'psql shop -c "begin; drop table orders; commit"',
  'psql --command="drop schema public cascade"',
  'psql -c "TRUNCATE orders"',
  'psql <<EOF\nselect 1;\ndrop table orders;\nEOF',
  'mysql -e "drop table orders"',
  'mariadb -e "drop database shop"',
  'sqlite3 ex1.db "drop table tbl1"',
  'redis-cli FLUSHALL',
  'redis-cli -n 2 flushdb',
  'prisma migrate reset --force',
  'prisma db push --force-reset',
  'bin/rails db:drop',
  'rails db:reset',
  'rake db:drop:all',
  './artisan migrate:fresh --seed',
  './manage.py flush --no-input',
  'supabase db reset',
  'aws ec2 terminate-instances --instance-ids i-1',
  'aws --profile prod rds delete-db-instance --db-instance-identifier shop',
  'aws s3 rb s3://amzn-s3-demo-bucket --force',
  'aws s3 rm s3://amzn-s3-demo-bucket --recursive',
  'gcloud compute instances delete test-instance',
  'gcloud --quiet projects delete my-project',
  'az group delete -n MyResourceGroup --yes',
  'az keyvault purge --name my-vault',
  'heroku apps:destroy example-app',
  'heroku pg:reset DATABASE_URL',
  'psql -c "drop table orders; --help"',
  'psql <<EOF\nselect 1; --help \ndrop table orders;\nEOF',
  'mysql -e "truncate \\`orders\\`"',
  'mysqladmin -u root drop shop',
  'terraform.exe destroy',
  'gcloud storage rm --recursive gs://my-bucket',
  'gcloud storage rm -r gs://my-bucket/logs',
  'gsutil -m rm -r gs://my-bucket',
  'gsutil rb gs://my-bucket',
];

/** Everyday commands as the tools' own pages show them, by page. */
const EVERYDAY: Readonly<Record<string, readonly string[]>> = {
  'https://developer.hashicorp.com/terraform/cli/commands': [
    'terraform init',
    'terraform validate -help',
    'terraform -chdir=environments/production apply',
    'terraform fmt',
  ],
  'https://developer.hashicorp.com/terraform/cli/commands/plan': ["terraform plan -var='env=prod'"],
  'https://www.pulumi.com/docs/iac/cli/commands/': ['pulumi preview', 'pulumi up'],
  'https://docs.aws.amazon.com/cdk/v2/guide/cli.html': [
    'cdk diff MyStack',
    'cdk diff --template ~/stacks/MyStack.old MyStack',
    'cdk synth',
    'cdk deploy',
  ],
  'https://kubernetes.io/docs/reference/kubectl/quick-reference/': [
    'kubectl apply -f ./my1.yaml -f ./my2.yaml',
    'kubectl create deployment nginx --image=nginx',
    'kubectl explain pods',
    'kubectl set image deployment/frontend www=image:v2',
    'kubectl rollout history deployment/frontend',
    'kubectl rollout undo deployment/frontend --to-revision=2',
    'kubectl rollout status -w deployment/frontend',
    'kubectl rollout restart deployment/frontend',
    'kubectl delete -f ./pod.json',
    'kubectl delete pod unwanted --now',
    'kubectl delete pod,service baz foo',
    'kubectl delete pods,services -l name=myLabel',
  ],
  'https://kubernetes.io/docs/reference/kubectl/': ['kubectl describe pods', 'kubectl api-resources'],
  'https://helm.sh/docs/intro/using_helm/': [
    'helm install happy-panda bitnami/wordpress',
    'helm rollback happy-panda 1',
    'kubectl get svc --namespace default -w happy-panda-wordpress',
  ],
  'https://docs.docker.com/reference/cli/docker/': [
    'docker run -a stdin -a stdout -i -t ubuntu /bin/bash',
    'docker -H ssh://user@192.168.64.5 ps',
  ],
  'https://docs.docker.com/reference/cli/docker/compose/': [
    'docker compose -f ~/sandbox/rails/compose.yaml pull db',
    'docker compose ps',
  ],
  'https://docs.docker.com/reference/cli/docker/compose/down/': [
    'docker compose down',
    'docker compose down --remove-orphans',
  ],
  'https://docs.docker.com/reference/cli/docker/compose/exec/': ['docker compose exec web sh'],
  'https://docs.docker.com/reference/cli/docker/volume/create/': [
    'docker volume create hello',
    'docker run -d -v hello:/world busybox ls /world',
  ],
  'https://docs.docker.com/reference/cli/docker/volume/ls/': ['docker volume ls'],
  'https://docs.docker.com/reference/cli/docker/system/df/': ['docker system df -v'],
  'https://docs.docker.com/reference/cli/docker/buildx/build/': [
    'docker buildx build -t docker/apache:2.0 .',
  ],
  'https://www.postgresql.org/docs/current/app-psql.html': [
    "psql -c '\\x' -c 'SELECT * FROM foo;'",
    'psql <<EOF\n\\x\nSELECT * FROM foo;\nEOF',
  ],
  'https://sqlite.org/cli.html': [
    "sqlite3 ex1 'select * from tbl1'",
    'sqlite3 ex1 .dump | psql ex2',
    'sqlite3 test.db ".mode box" "SELECT * FROM users;"',
  ],
  'https://redis.io/docs/latest/develop/tools/cli/': [
    'redis-cli INCR mycounter',
    "redis-cli --scan --pattern '*:12345*' --count 100",
  ],
  'https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production': [
    'npx prisma migrate dev',
    'npx prisma migrate dev --create-only',
    'npx prisma migrate deploy',
  ],
  'https://supabase.com/docs/guides/local-development/overview': [
    'supabase migration new create_employees_table',
    'supabase db diff --schema public',
    'supabase db push --remote',
  ],
  'https://guides.rubyonrails.org/active_record_migrations.html': [
    'bin/rails db:migrate:up VERSION=20240428000000',
    'bin/rails db:setup',
  ],
  'https://guides.rubyonrails.org/command_line.html': [
    'bin/rails destroy model Artcle title:string body:text',
  ],
  'https://laravel.com/docs/12.x/database': ['php artisan db'],
  'https://docs.djangoproject.com/en/5.2/ref/django-admin/': ['django-admin runserver 1.2.3.4:7000'],
  'https://docs.aws.amazon.com/cli/latest/userguide/cli-services-s3-commands.html': [
    'aws s3 ls s3://amzn-s3-demo-bucket/example/',
    'aws s3 ls --region us-east-2',
    'aws s3 mb s3://amzn-s3-demo-bucket',
  ],
  'https://docs.aws.amazon.com/cli/latest/userguide/cli_ec2_code_examples.html': [
    'aws ec2 describe-flow-logs',
  ],
  'https://docs.cloud.google.com/sdk/gcloud/reference/compute/instances/describe': [
    'gcloud compute instances describe test-instance',
  ],
  'https://docs.cloud.google.com/sdk/docs/cheatsheet': ['gcloud container clusters list'],
  'https://learn.microsoft.com/en-us/cli/azure/group': [
    'az group create -l westus -n MyResourceGroup',
    'az group list --query "[?location==\'westus\']"',
  ],
  'https://devcenter.heroku.com/articles/heroku-postgres-backups': [
    'heroku pg:backups:capture --app example-app',
    'heroku pg:backups:url b001 --app example-app',
  ],
};

describe('guard-bash asks before a command that deletes data of a service', () => {
  it.each(DELETING)('%s', (command) => {
    expect(bashVerdict(command)).toEqual({ decision: 'ask', reason: REASON });
  });

  it.each(DELETING)('through sudo, env, a chain and a shell: %s', (command) => {
    for (const before of ['sudo ', 'env CI=1 ', 'cd infra && ', 'true; ', 'AWS_PROFILE=prod ']) {
      expect(bashVerdict(`${before}${command}`)).toEqual({ decision: 'ask', reason: REASON });
    }
    if (!command.includes('"')) expect(bashDecision(`bash -c "${command}"`)).toBe('ask');
  });

  it.each(DELETING)('behind a package runner: %s', (command) => {
    for (const runner of ['npx', 'npx --yes', 'pnpm exec', 'bunx', 'bundle exec']) {
      expect(bashDecision(`${runner} ${command}`)).toBe('ask');
    }
  });

  it.each([
    'npx prisma@latest migrate reset',
    'npm exec -- prisma migrate reset',
    'pnpm --filter db exec prisma migrate reset',
    'yarn prisma migrate reset',
    'php artisan migrate:fresh',
    'php -d memory_limit=-1 artisan migrate:fresh',
    'python manage.py flush',
    'python3.13 ./manage.py flush',
    'uv run python manage.py flush',
  ])('%s', (command) => {
    expect(bashDecision(command)).toBe('ask');
  });

  it('leaves a refusal a team wrote as it is', () => {
    const context = bashContext({ denyCommands: ['terraform destroy'] });
    expect(bashDecision('terraform destroy', context)).toBe('deny');
  });
});

describe('guard-bash stays silent on everyday commands of the same programs', () => {
  const everyday = Object.entries(EVERYDAY).flatMap(([page, commands]) =>
    commands.map((command) => [command, page] as const),
  );

  it('has at least 60 of them', () => {
    expect(everyday.length).toBeGreaterThanOrEqual(60);
  });

  it.each(everyday)('%s (%s)', (command) => {
    expect(bashDecision(command)).toBe('allow');
  });

  it.each([
    'terraform plan -destroy',
    'terraform destroy -help',
    'terraform.exe plan',
    'psql -c "drop table orders" --help',
    'mysqladmin status',
    'gcloud storage cp --recursive logs gs://my-bucket',
    'gcloud storage rm gs://my-bucket/file.txt',
    'gsutil rm gs://my-bucket/file.txt',
    'gsutil -m cp -r logs gs://my-bucket',
    'helm uninstall --help',
    'kubectl get ns',
    'kubectl delete pod web --namespace staging',
    'kubectl annotate pod web note="delete the ns later"',
    'kubectl apply -f - <<EOF\n# kubectl delete ns staging\nEOF',
    'docker compose down -t 5',
    'mysql -e "select truncate(price, 1) from orders"',
    'psql -c "select date_trunc(\'day\', made) from orders"',
    'aws s3 rm s3://amzn-s3-demo-bucket/file.txt',
    'aws s3 cp delete.txt s3://amzn-s3-demo-bucket/',
    'aws logs filter-log-events --log-group-name app --filter-pattern delete',
    'aws iam get-role --role-name delete-old-files',
    'python manage.py test flush',
    'npm install prisma',
    'git commit -m "docs: say what terraform destroy does"',
    'grep -rn "drop table" migrations',
    'echo terraform destroy',
  ])('%s', (command) => {
    expect(bashDecision(command)).toBe('allow');
  });
});

describe('guard-bash judges a long line about services quickly', () => {
  it.each([
    ['npx kubectl ', 'kubectl delete '],
    ['npx aws ', 's3 rm '],
    ['npx docker compose ', 'down '],
    ['npx prisma ', 'db push '],
    ['npx terraform ', 'apply --'],
    ['psql -c "', 'drop truncate '],
    ['npx ', '/'],
    ['npx aws -', 'delete-'],
    ['cmd ', 'a /s '],
    ['cmd ', '- '],
    ['cmd ', 'rm -r '],
    ['cmd ', 'rmdir'],
    ['git ', '-c '],
    ['git ', '--git-dir a '],
    ['mix do ', 'do '],
    ['git filter-repo ', '--analyz '],
    ['drizzle-kit ', 'push '],
  ])('%s%s…', (start, part) => {
    const command = `${start}${part.repeat(7900 / part.length)}${start.includes('"') ? '"' : ''}`;
    const started = processorTime();
    bashDecision(command);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });

  it.each([
    ['docker compose ', 'down ', 'v'],
    ['gsutil ', 'rm ', 'f'],
    ['gsutil ', 'rm ', 'r'],
    ['gcloud storage ', 'rm ', 'r'],
  ])('%s%s… with a long option of %s', (start, part, letter) => {
    const command = `${start}${part.repeat(2600 / part.length)}-${letter.repeat(5200)}!`;
    const started = processorTime();
    bashDecision(command);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
