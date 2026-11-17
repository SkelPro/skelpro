# SkelPro plugin for Claude Code

Create projects and feature modules from your team's SkelPro templates, and check project structure, instead of hand-writing boilerplate.

It installs two things:

- the **SkelPro Agent Skill**, which tells Claude when to use SkelPro (starting a project, adding a module, checking structure);
- the **SkelPro MCP server** (`npx -y skelpro mcp`), which gives Claude typed tools for templates.

## Install

```bash
claude plugin marketplace add SkelPro/skelpro-plugin
claude plugin install skelpro@skelpro
```

Inside a session, `/plugin marketplace add SkelPro/skelpro-plugin` and `/plugin install skelpro@skelpro` do the same.

SkelPro needs Node.js 20.19+, 22.12+ or 23+. Templates come from `.skelpro/templates/` in your repository, `~/.skelpro/templates/`, and URLs in `~/.skelpro/config.json`; see https://github.com/SkelPro/skelpro.

This repository is generated from the SkelPro repository by `node scripts/build-claude-plugin.mjs`; change the skill there, not here.
