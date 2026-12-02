import inquirer from "inquirer";
import typeglide from "typeglide";
import { tone } from "tonelog";

import type { Actions, Answers } from "./types/structures";
import { createTemplate, scaffoldTemplate, fetchTemplate } from "./actions";
import { ASCII_ART } from "./utils/constant";

// Actions available to the developer
const choices: Actions[] = [
  {
    name: "📁 Create project - Scaffolds JSON template for your new project",
    value: "Scaffold template",
  },
  {
    name: "📦 Save template - Saves a new reusable project template in a JSON file",
    value: "Create template",
  },
  {
    name: "🌐 Remote template - Fetch template from URL and scaffold project",
    value: "Fetch and Scaffold",
  },
  { name: "Exit", value: "Exit" },
];

export default async function main() {
  console.log(`${ASCII_ART}`);

  // Simulate a typing effect
  await typeglide({
    strings: [
      tone.bright_cyan("\n 💀 SkelPro"),
      tone.white(`Where projects get their bones structured!\n`),
    ],
    backspace: false,
    singleLine: true,
    separator: " - ", // Seperate title from the description
  });

  // Prompt
  const answers = await inquirer.prompt([
    {
      type: "select", // inquirer 14 renamed "list" to "select"
      name: "action",
      message: "What would you like to do?",
      choices: choices,
    },
    {
      type: "input",
      name: "srcPath",
      message: "Enter the path to your template directory:",
      when: (answers) => answers.action === "Create template",
      validate: (input) => (input ? true : "Path cannot be empty"),
    },
    {
      type: "input",
      name: "srcPath",
      message: "Enter the path to your template:",
      when: (answers) => answers.action === "Scaffold template",
      validate: (input) => (input ? true : "Path cannot be empty"),
    },
    {
      type: "input",
      name: "fileName",
      message: "Give your template a name:",
      when: (answers) => answers.action === "Create template",
      validate: (input) => (input ? true : "Template name cannot be empty"),
    },
    {
      type: "input",
      name: "url",
      message: "Enter the URL to fetch the template from:",
      when: (answers) => answers.action === "Fetch and Scaffold",
      validate: (input) => (input ? true : "URL cannot be empty"),
    },
    {
      type: "input",
      name: "baseName",
      message: "What's the name of your project:",
      when: (answers) =>
        answers.action === "Scaffold template" ||
        answers.action === "Fetch and Scaffold",
      validate: (input) => (input ? true : "Project name cannot be empty"),
    },
    {
      type: "confirm",
      name: "install",
      message: "Do you want to install dependencies:",
      when: (answers) =>
        answers.action === "Scaffold template" ||
        answers.action === "Fetch and Scaffold",
    },
    {
      type: "confirm",
      name: "worktree",
      message: "Create as Git worktree (isolated agent branch)?",
      when: (answers) =>
        answers.action === "Scaffold template" ||
        answers.action === "Fetch and Scaffold",
    },
    {
      type: "input",
      name: "branchName",
      message: "Enter Git branch name:",
      validate(value) {
        if (!value.trim()) {
          return "Branch name is required when using worktree mode";
        }

        return true;
      },
      when: (answers) => answers.worktree === true,
    },
  ]);

  // inquirer 14 types answers generically; the questions above produce exactly these fields.
  await setup(answers as unknown as Answers); // Carry out the selected action
}

// Defined the setup function
async function setup(answers: Answers) {
  console.log(tone.gray(`Bone by Bone, Hang on tight${tone.white("...")}\n`));

  try {
    switch (answers.action) {
      case "Create template": {
        await createTemplate(answers.srcPath, answers.fileName);
        break;
      }
      case "Scaffold template": {
        await scaffoldTemplate(
          answers.srcPath,
          answers.baseName,
          answers.install,
          answers.worktree,
          answers.branchName,
        );
        console.log("");
        break;
      }
      case "Fetch and Scaffold": {
        await fetchTemplate(
          answers.url,
          answers.baseName,
          answers.install,
          answers.worktree,
          answers.branchName,
        );
        console.log("");
        break;
      }
      case "Exit":
        console.log("Exit.");
        break;
      default:
        console.log("End.");
    }
  } catch (error) {
    console.log(tone.error("⚠ Something went wrong."));
    // Rethrow so the CLI exits with a non-zero code.
    throw error;
  }
}
