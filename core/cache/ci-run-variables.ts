/* Cspell:words tracestate unblocker */

/**
 * Variables of GitHub Actions
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/variables
 * and https://github.com/actions/runner): the run with its number and attempt,
 * the commits, who started it, the files of each step, the orchestration id,
 * the runner, and the tokens the runner gives the job.
 */
const GITHUB_ACTIONS = [
  'GITHUB_RUN_ID',
  'GITHUB_RUN_NUMBER',
  'GITHUB_RUN_ATTEMPT',
  'GITHUB_SHA',
  'GITHUB_WORKFLOW_SHA',
  'GITHUB_ACTOR',
  'GITHUB_ACTOR_ID',
  'GITHUB_TRIGGERING_ACTOR',
  'GITHUB_ENV',
  'GITHUB_OUTPUT',
  'GITHUB_PATH',
  'GITHUB_STATE',
  'GITHUB_STEP_SUMMARY',
  'GITHUB_ARTIFACTS',
  'GITHUB_ARTIFACTS_LIST',
  'ACTIONS_ORCHESTRATION_ID',
  'RUNNER_NAME',
  'RUNNER_TRACKING_ID',
  'ACTIONS_RUNNER_POD_NAME',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  'ACTIONS_ID_TOKEN_REQUEST_URL',
  'ACTIONS_RUNTIME_TOKEN',
]

/**
 * Variables of GitLab CI/CD
 * (https://docs.gitlab.com/ci/variables/predefined_variables/): the pipeline
 * and the job with their times, trace context and tokens, the commits, who
 * started the pipeline, the runner and the slot the job runs in, and the builds
 * of the runner and of GitLab itself, which GitLab.com updates often and which
 * no test runs, unlike the tools of a machine image.
 */
const GITLAB = [
  'CI_PIPELINE_ID',
  'CI_PIPELINE_IID',
  'CI_PIPELINE_URL',
  'CI_PIPELINE_CREATED_AT',
  'CI_UPSTREAM_PIPELINE_ID',
  'CI_UPSTREAM_JOB_ID',
  'CI_JOB_ID',
  'CI_JOB_URL',
  'CI_JOB_STARTED_AT',
  'CI_JOB_STARTED_AT_SLUG',
  'CI_JOB_RETRY_COUNT',
  'CI_TRACEPARENT',
  'CI_TRACESTATE',
  'CI_JOB_TOKEN',
  'CI_REGISTRY_PASSWORD',
  'CI_DEPENDENCY_PROXY_PASSWORD',
  'CI_REPOSITORY_URL',
  'CI_COMMIT_SHA',
  'CI_COMMIT_SHORT_SHA',
  'CI_COMMIT_BEFORE_SHA',
  'CI_COMMIT_DEFAULT_BRANCH_BASE_SHA',
  'CI_COMMIT_MESSAGE',
  'CI_COMMIT_MESSAGE_IS_TRUNCATED',
  'CI_COMMIT_TITLE',
  'CI_COMMIT_DESCRIPTION',
  'CI_COMMIT_TIMESTAMP',
  'CI_COMMIT_AUTHOR',
  'CI_COMMIT_USER_LOGIN',
  'CI_MERGE_REQUEST_DIFF_ID',
  'CI_MERGE_REQUEST_DIFF_BASE_SHA',
  'CI_MERGE_REQUEST_SOURCE_BRANCH_SHA',
  'CI_MERGE_REQUEST_TARGET_BRANCH_SHA',
  'CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_SHA',
  'CI_EXTERNAL_PULL_REQUEST_TARGET_BRANCH_SHA',
  'GITLAB_USER_ID',
  'GITLAB_USER_LOGIN',
  'GITLAB_USER_EMAIL',
  'GITLAB_USER_NAME',
  'CI_RUNNER_ID',
  'CI_RUNNER_DESCRIPTION',
  'CI_RUNNER_SHORT_TOKEN',
  'CI_RUNNER_TAGS',
  'CI_RUNNER_VERSION',
  'CI_RUNNER_REVISION',
  'CI_CONCURRENT_ID',
  'CI_CONCURRENT_PROJECT_ID',
  'CI_BUILD_NETWORK_NAME',
  'CI_SERVER_REVISION',
]

/**
 * Variables of CircleCI (https://circleci.com/docs/reference/variables/): the
 * pipeline, the workflow and the job with their number, URL and OIDC tokens,
 * the commit, who started it, and the files of the job.
 */
const CIRCLECI = [
  'CIRCLE_PIPELINE_ID',
  'CIRCLE_WORKFLOW_ID',
  'CIRCLE_WORKFLOW_WORKSPACE_ID',
  'CIRCLE_WORKFLOW_JOB_ID',
  'CIRCLE_BUILD_NUM',
  'CIRCLE_BUILD_URL',
  'CIRCLE_SHA1',
  'CIRCLE_USERNAME',
  'CIRCLE_OIDC_TOKEN',
  'CIRCLE_OIDC_TOKEN_V2',
  'CIRCLE_OIDC_TOKEN_V3',
  'CIRCLE_CONTINUATION_KEY',
  'CIRCLE_INTERNAL_SCRATCH',
  'CIRCLE_INTERNAL_TASK_DATA',
  'CIRCLE_SHELL_ENV',
]

/**
 * Variables of Buildkite
 * (https://buildkite.com/docs/pipelines/configure/environment-variables and
 * https://github.com/buildkite/agent): the build, the job, the step and its
 * group with the retry count, the commits, who wrote, started or unblocked the
 * build, the build it was rebuilt or triggered from, the GitHub event that
 * started it, the agent with its tokens and the files of the job, the node of
 * the Kubernetes stack, and the instance and the folder of the Docker
 * configuration of the Elastic CI Stack for AWS.
 */
const BUILDKITE = [
  'BUILDKITE_BUILD_ID',
  'BUILDKITE_BUILD_NUMBER',
  'BUILDKITE_BUILD_URL',
  'BUILDKITE_JOB_ID',
  'BUILDKITE_STEP_ID',
  'BUILDKITE_GROUP_ID',
  'BUILDKITE_RETRY_COUNT',
  'BUILDKITE_COMMIT',
  'BUILDKITE_MESSAGE',
  'BUILDKITE_PULL_REQUEST_HEAD_COMMIT',
  'BUILDKITE_MERGE_QUEUE_BASE_COMMIT',
  'BUILDKITE_BUILD_AUTHOR',
  'BUILDKITE_BUILD_AUTHOR_EMAIL',
  'BUILDKITE_BUILD_CREATOR',
  'BUILDKITE_BUILD_CREATOR_EMAIL',
  'BUILDKITE_BUILD_CREATOR_TEAMS',
  'BUILDKITE_UNBLOCKER',
  'BUILDKITE_UNBLOCKER_EMAIL',
  'BUILDKITE_UNBLOCKER_ID',
  'BUILDKITE_UNBLOCKER_TEAMS',
  'BUILDKITE_REBUILT_FROM_BUILD_ID',
  'BUILDKITE_REBUILT_FROM_BUILD_NUMBER',
  'BUILDKITE_TRIGGERED_FROM_BUILD_ID',
  'BUILDKITE_TRIGGERED_FROM_BUILD_NUMBER',
  'BUILDKITE_GITHUB_DEPLOYMENT_ID',
  'BUILDKITE_GITHUB_COMMENT_ID',
  'BUILDKITE_GITHUB_REVIEW_ID',
  'BUILDKITE_AGENT_ID',
  'BUILDKITE_AGENT_NAME',
  'BUILDKITE_AGENT_PID',
  'BUILDKITE_AGENT_ACCESS_TOKEN',
  'BUILDKITE_AGENT_JOB_API_TOKEN',
  'BUILDKITE_AGENT_JOB_API_SOCKET',
  'BUILDKITE_AGENT_JOB_TIMEOUT_FILE',
  'BUILDKITE_ENV_FILE',
  'BUILDKITE_ENV_JSON_FILE',
  'BUILDKITE_JOB_LOG_TMPFILE',
  'BUILDKITE_K8S_NODE',
  'BUILDKITE_AGENT_META_DATA_AWS_INSTANCE_ID',
  'BUILDKITE_AGENT_META_DATA_AWS_INSTANCE_TYPE',
  'BUILDKITE_AGENT_META_DATA_AWS_INSTANCE_LIFE_CYCLE',
  'BUILDKITE_AGENT_META_DATA_AWS_AVAILABILITY_ZONE',
  'BUILDKITE_DOCKER_CONFIG_TEMP_DIRECTORY',
]

/**
 * Variables a new machine of a runner, or a new start of the service it runs
 * as, sets anew: the ids systemd gives that service, which programs only
 * compare with their own process and output (systemd.exec(5)), as on the Linux
 * machines of GitHub Actions, and the processor of a Windows machine.
 */
const MACHINES = [
  'INVOCATION_ID',
  'JOURNAL_STREAM',
  'SYSTEMD_EXEC_PID',
  'WATCHDOG_PID',
  'PROCESSOR_IDENTIFIER',
  'PROCESSOR_LEVEL',
  'PROCESSOR_REVISION',
]

/**
 * Environment variables that only tell which run, attempt, job, step or machine
 * of GitHub Actions, GitLab CI/CD, CircleCI or Buildkite it is, and change with
 * each: ids and numbers, commits, who started the run, files of a step, the
 * runner with the tokens it gives the job, and ids of the machine. They are
 * left out of the hash of all variables that test files which list the
 * variables depend on (`indexEnvironmentHashes`), and still count where code
 * reads them by name. What tells what a run does stays in it, such as `CI`, the
 * branch or the event, and so do the versions of the machine image, where the
 * project is checked out and settings programs read, such as `BASH_ENV`,
 * `DOCKER_CONFIG`, `SSH_AUTH_SOCK`, `HOSTNAME` or a `GITHUB_TOKEN` a workflow
 * passes on.
 */
export const CI_RUN_VARIABLES: ReadonlySet<string> = new Set([
  ...GITHUB_ACTIONS,
  ...BUILDKITE,
  ...CIRCLECI,
  ...MACHINES,
  ...GITLAB,
])
