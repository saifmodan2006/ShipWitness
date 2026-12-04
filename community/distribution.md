# Distribution checklist

1. Confirm the npm tarball and the GitHub release correspond to the reviewed tag.
2. Validate the MCP manifest, publish after npm, and check the exact registry version.
3. Test client configuration separately from a live model session.
4. Verify each directory listing before adding public badges or claiming publication.

| Channel                           | Status                                                                                                                     | Next required check                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| npm                               | [0.1.1 published](https://www.npmjs.com/package/shipwitness/v/0.1.1)                                                       | Verify installs for the next release                                                          |
| Official MCP Registry             | [0.1.1 active](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.saifmodan2006%2Fshipwitness/versions/0.1.1) | Verify the manifest for the next release                                                      |
| Skills.sh                         | [Direct skill page](https://www.skills.sh/saifmodan2006/shipwitness/shipwitness-verification)                              | Search discovery tracked in [skills #2951](https://github.com/vercel-labs/skills/issues/2951) |
| Glama                             | [ShipWitness MCP server](https://glama.ai/mcp/servers/saifmodan2006/ShipWitness)                                           | Check the build after the next release                                                        |
| Smithery                          | Current directory reviewed. A self-serve local stdio submission route remains unverified.                                  | Check for a compatible directory submission route                                             |
| GitHub Marketplace                | [Public root Action](https://github.com/marketplace/actions/shipwitness)                                                   | Verify the next Marketplace release                                                           |
| Awesome MCP Servers               | [Submitted under Developer Tools](https://github.com/punkpeye/awesome-mcp-servers/pull/21665)                              | Maintainer review                                                                             |
| Awesome AI Coding Tools           | [Submitted under Testing and QA](https://github.com/ai-for-developers/awesome-ai-coding-tools/pull/1519)                   | Maintainer review                                                                             |
| Hacker News, DEV and Product Hunt | Launch material prepared for review                                                                                        | Owner review and platform submission                                                          |

The desktop dashboard, GitHub documentation and npm CLI remain local-first. Remote execution is outside the distribution design.

The launch post on [X](https://x.com/modan_saif55342/status/2128750339608498271) links to the recorded verification demo.

Installing directly from the GitHub source was verified in a disposable project. [Skill source and installation instructions](../skills)

On December 4, 2026, `npx skills@1.10.0 find ShipWitness` and all five API queries in the upstream issue returned ShipWitness Verification. The direct skill page returned HTTP 200. The upstream issue is still open.

Glama accepts open-source MCP servers from a GitHub repository. Its automatic MCP Registry sync for hosted connectors applies to Streamable HTTP endpoints. ShipWitness uses local stdio. [Glama submission requirements](https://glama.ai/mcp/faq)

Smithery retired its connection service, accounts, and CLI in October 2026. Its directory now runs through Arcade. [Smithery service update](https://www.smithery.ai/future)

## Contributor roadmap

- Add CI coverage for the [published MCP configuration examples](https://github.com/saifmodan2006/ShipWitness/issues/4).
- Track [Node.js 22 runtime support](https://github.com/saifmodan2006/ShipWitness/issues/6). The [v0.1.1 published package smoke checks](https://github.com/saifmodan2006/ShipWitness/actions/runs/47285995657) passed on Windows, macOS and Linux.
- Improve the [dashboard's filtered empty state](https://github.com/saifmodan2006/ShipWitness/issues/2) and add [monorepo](https://github.com/saifmodan2006/ShipWitness/issues/3) and [Compose](https://github.com/saifmodan2006/ShipWitness/issues/1) recipes.
- Extend benchmark coverage with build and runtime checks on pinned public fixtures. Track clean controls, seeded defects, false positives, and inconclusive runs separately.
