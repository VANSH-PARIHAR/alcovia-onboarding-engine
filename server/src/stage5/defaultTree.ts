// Question tree v1, seeded into question_trees. Mirrors Alcovia's Vision × Execution × Drive themes:
// exam track, interests/career curiosity, a startup idea, sport/health, study habits, what they want from a mentor.
// Every showIf references only EARLIER questions (validateTree enforces it).
import type { Tree } from "./tree";

export const defaultTree: Tree = {
  questions: [
    {
      id: "grade", prompt: "Which grade are you in?", type: "single",
      options: ["6", "7", "8", "9", "10"].map((g) => ({ value: g, label: `Grade ${g}` })),
      showIf: null, sets: { grade: "answer" },
    },
    {
      id: "exam_prep", prompt: "Are you preparing for a competitive exam?", type: "single",
      help: "Like JEE, NEET or an Olympiad. It's totally fine to say no!",
      options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No, not yet" }],
      showIf: null, sets: { track: "answer" },
    },
    {
      id: "which_exam", prompt: "Which exam are you preparing for?", type: "single",
      options: [
        { value: "jee", label: "JEE (engineering)" }, { value: "neet", label: "NEET (medicine)" },
        { value: "olympiad", label: "Olympiads" }, { value: "ntse", label: "NTSE" }, { value: "other", label: "Something else" },
      ],
      showIf: { q: "exam_prep", op: "eq", value: "yes" },
    },
    {
      id: "exam_year", prompt: "When is your exam?", type: "single",
      options: [{ value: "this_year", label: "This year" }, { value: "next_year", label: "Next year" }, { value: "later", label: "Two or more years away" }],
      showIf: { q: "exam_prep", op: "eq", value: "yes" },
    },
    {
      id: "interests", prompt: "What do you love spending time on?", type: "multi", help: "Pick as many as you like.",
      options: [
        { value: "science", label: "Science & tech" }, { value: "coding", label: "Coding" },
        { value: "entrepreneurship", label: "Starting a business" }, { value: "sports", label: "Sports & fitness" },
        { value: "arts", label: "Art, music or design" }, { value: "writing", label: "Writing & debating" },
        { value: "social_impact", label: "Helping my community" },
      ],
      showIf: null,
    },
    {
      id: "business_stage", prompt: "Nice! Where are you with your business idea?", type: "single",
      options: [
        { value: "curious", label: "Just curious for now" }, { value: "idea", label: "I have an idea" },
        { value: "building", label: "I'm already building it" }, { value: "selling", label: "I've made my first sale" },
      ],
      showIf: { q: "interests", op: "includes", value: "entrepreneurship" },
    },
    {
      id: "business_idea", prompt: "Tell us about your idea in a line or two.", type: "text",
      showIf: { all: [
        { q: "interests", op: "includes", value: "entrepreneurship" },
        { q: "business_stage", op: "in", value: ["idea", "building", "selling"] },
      ] },
    },
    {
      id: "sport", prompt: "Which sport do you play most?", type: "single",
      options: [
        { value: "cricket", label: "Cricket" }, { value: "football", label: "Football" }, { value: "badminton", label: "Badminton" },
        { value: "tennis", label: "Tennis" }, { value: "athletics", label: "Athletics" }, { value: "swimming", label: "Swimming" }, { value: "other", label: "Something else" },
      ],
      showIf: { q: "interests", op: "includes", value: "sports" },
    },
    {
      id: "activity_hours", prompt: "How many hours a week do you play or train?", type: "single",
      options: [{ value: "lt3", label: "Less than 3" }, { value: "3to7", label: "3 to 7" }, { value: "gt7", label: "More than 7" }],
      showIf: { q: "interests", op: "includes", value: "sports" },
    },
    {
      id: "study_hours", prompt: "How focused do your study hours feel right now?", type: "scale",
      help: "1 = I struggle to focus, 5 = I'm in the zone most days.",
      showIf: null,
    },
    {
      id: "study_struggle", prompt: "What gets in the way most?", type: "single",
      options: [
        { value: "phone", label: "My phone" }, { value: "planning", label: "Not knowing what to study" },
        { value: "motivation", label: "Motivation" }, { value: "time", label: "Too many activities" },
      ],
      showIf: { q: "study_hours", op: "in", value: [1, 2] },
    },
    {
      id: "mentor_hope", prompt: "What would you love a mentor to help you with?", type: "text",
      help: "Anything at all. Your mentor will read this before your first session.",
      showIf: null,
    },
  ],
};
