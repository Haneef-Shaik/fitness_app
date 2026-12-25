/** One read from this repository's GitHub API, with the workflow's own read-only token. */
export async function github(path, { env = process.env, fetcher = fetch } = {}) {
  const response = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28',
    },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return response.json();
}
