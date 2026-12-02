# Listing SkelPro in directories

Where to list SkelPro so people (and their agents) find it, and the text to use. Do this **after the release that ships the skill is on npm**: every listing points at `npx skelpro install-skill`, which older versions don't have.

Each site's submission process changes; follow its own instructions (usually a pull request or a form) and use the copy below.

## Where

| Directory | What to list | Notes |
|---|---|---|
| Official MCP Registry ([registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io)) | The MCP server, `io.github.SkelPro/skelpro` | Automatic: after each npm release, the release workflow runs `mcp-registry.yml`, which waits for the version on npm and publishes `server.json`. If it fails, re-run that job, or run "Publish to the MCP Registry" by hand with the version. |
| Claude Code plugin marketplace | `SkelPro/skelpro-plugin` | Publish [claude-plugin/](claude-plugin) as that repository first (`npm run build:plugin` regenerates it). Then submit it to community plugin lists. |
| [awesome-copilot](https://awesome-copilot.github.com) | The skill | GitHub's community collection of Copilot customizations, including skills. |
| [skills.sh](https://skills.sh) | The skill | A public directory of Agent Skills. |
| [SkillsMP](https://www.skillsmp.com) | The skill | A large Agent Skills marketplace. |
| "Awesome" lists on GitHub (Claude Code, Agent Skills, MCP servers) | Skill, plugin or MCP server, as each list accepts | Search GitHub for current, maintained lists; most take a one-line pull request. |
| `SkelPro/templates` | [official-templates/](official-templates) | Publish as its own repository so the raw URLs in its README work. |

## Copy

**Name:** SkelPro

**One line (under 100 characters):**
Create projects and modules from your team's templates, and check they keep their structure.

**Short description:**
SkelPro gives coding agents your team's project templates. When you ask for a new service, package or feature module, the agent creates it from the approved template instead of writing boilerplate from memory, then runs `skelpro check` to confirm the layout before it finishes. It works with Claude Code, Codex, Gemini CLI, Cursor and GitHub Copilot.

**Install:**

```bash
npx skelpro install-skill --global                 # Claude Code, Codex, Gemini CLI, Cursor
npx skelpro install-skill --global --agent copilot # GitHub Copilot
```

**What's in the skill (for directories that ask about safety):**
Instructions only: `SKILL.md` and one reference file, with no scripts or binaries. Every command it runs is a `skelpro` command visible in the file. It ships inside the npm package (published with provenance from github.com/SkelPro/skelpro), records its version and a content hash, and is never overwritten after you edit it. It tells agents to preview with `--dry-run`, never overwrite files, and use only the team's own templates.

**Tags:** scaffolding, project-templates, code-generation, architecture, agents-md, mcp, claude-code, codex, gemini-cli, cursor, github-copilot

**License:** Apache-2.0

**Links:**
- Source: https://github.com/SkelPro/skelpro
- npm: https://www.npmjs.com/package/skelpro
- Docs for agents: https://github.com/SkelPro/skelpro/blob/main/docs/mcp.md
