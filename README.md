# DOOM – News Verification System

## 1. What is DOOM?

DOOM is a news verification project that we developed to help people check whether information shared on the internet is supported by reliable evidence or not.

Nowadays, we see many news articles, WhatsApp forwards, Instagram posts and other information being shared online. Sometimes the information is correct, sometimes it is misleading, and sometimes we do not know whether it is true or false.

Our main goal with this project is to make it easier for people to check such information before believing it or sharing it with others.

Instead of simply giving a TRUE or FALSE result, DOOM tries to understand the information, identify its main claims and check the available evidence.

## 2. A Real-Life Example

Let's say someone sends you a WhatsApp message saying:

"All college examinations have been cancelled by the government from tomorrow."

Now, you don't know whether this message is real or fake.

Normally, you might search Google, visit different websites and spend time trying to find the correct information.

But with DOOM, the process is a little different.

1. You open the DOOM website.
2. You paste the message or upload a news article or document.
3. DOOM reads the submitted information and identifies the important claims.
4. Its AI verification system analyses those claims and checks the available supporting evidence.
5. When Google Search grounding is enabled and available, it retrieves relevant web sources and provides source links.
6. DOOM presents the result along with the available evidence and limitations.

This helps users understand why a particular claim received a particular result instead of simply trusting an AI-generated answer.

## 3. What We Have Built

We have divided the project into different parts so that each part has its own responsibility.

**Frontend**

We created the website using HTML, CSS and JavaScript. This is the part users interact with. Users can submit information, upload files and view verification results.

**Backend**

We used Node.js and Express.js to handle requests from the frontend, process submitted information, communicate with the AI service and manage the results.

**AI Verification using Google Gemini**

We integrated Google's Gemini API to identify individual claims and analyse the available evidence. The system uses Google Search grounding when it is enabled and supported by the configured account.

**Google Fact Check Tools API**

We also included the Google Fact Check Tools API as an optional service. It helps search for previously published fact-check reviews related to the submitted claims.

**Database**

We used PostgreSQL to save verification history, individual claims, results, evidence information and other related details. This allows previous investigations to be retrieved later.

**File Upload**

Users can also upload supported files instead of copying and pasting the entire content manually.

Supported formats include:

- PDF
- TXT
- MD
- DOCX
- PNG
- JPG / JPEG
- WEBP

The maximum upload size is 10 MB.

**Optional Machine Learning**

We also included a separate Python-based service using FastAPI and Scikit-learn for supplementary machine-learning functionality.

However, a genuine trained classification model is not currently available because the supplied dataset did not pass the required validation checks. Therefore, ML predictions remain disabled. The main Gemini-based verification system does not depend on this service.

## 4. Understanding the Results

DOOM provides four main types of verdicts.

| Result | Meaning |
|---|---|
| SUPPORTED | The available evidence supports the claim. |
| REFUTED | The available evidence contradicts the claim. |
| MIXED | The claim contains both supported and conflicting information. |
| UNVERIFIED | There is not enough reliable evidence to reach a conclusion. |

One important thing to understand is that UNVERIFIED does not mean FALSE.

It simply means that the system could not find enough reliable evidence to make a proper decision.

## 5. Technologies We Used

The main technologies used in this project are:

- HTML – Website structure
- CSS – Website design and styling
- JavaScript – Frontend functionality
- Node.js – Backend runtime
- Express.js – Backend framework
- PostgreSQL – Database
- Google Gemini API – AI-based claim analysis
- Google Fact Check Tools API – Previously published fact-check searches
- Python, FastAPI and Scikit-learn – Optional machine-learning service

## 6. How to Run the Project

To run this project on a Windows computer, follow these steps.

### Requirements

- Node.js 20 or newer
- npm
- PostgreSQL 15 or newer
- Google Gemini API key
- Google Fact Check API key (optional)

### Step 1: Open the Project

Open the project folder in Visual Studio Code.

Make sure the terminal is opened inside the main project folder, where the `package.json` file is located.

### Step 2: Create the Database

Open PostgreSQL using pgAdmin or another PostgreSQL tool.

Create a database named:

`doom_db`

You can execute this SQL command:

```sql
CREATE DATABASE doom_db;
```

Skip this step if the database already exists.

### Step 3: Configure Environment Variables

Open the VS Code terminal and execute:

```powershell
Copy-Item .env.example .env
```

Then open the `.env` file and enter your PostgreSQL password and Gemini API key.

Example:

```env
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/doom_db
PGSSL=false

GEMINI_API_KEY=YOUR_GEMINI_API_KEY

GOOGLE_FACT_CHECK_API_KEY=YOUR_FACT_CHECK_API_KEY

GEMINI_USE_SEARCH=true
```

The Google Fact Check API key is optional.

Keep your API keys private. Never upload your actual `.env` file to GitHub or share it publicly.

### Step 4: Install Dependencies

Run:

```bash
npm install
```

This installs the required Node.js packages.

### Step 5: Check the Project

Run:

```bash
npm run check
```

Then:

```bash
npm test
```

These commands check JavaScript syntax and run the automated backend tests.

### Step 6: Start DOOM

Run:

```bash
npm start
```

Once the server starts, open your browser and visit:

http://localhost:5000

You can also check the server status here:

http://localhost:5000/api/health

The backend creates the required database tables when the server starts.

Alternatively, Windows users can use the `start.bat` file to install dependencies, run checks and start the application.

## 7. Important Things to Remember

- DOOM is an AI-assisted verification tool, not a guarantee that every result is correct.
- Always check the original source links and publication dates before trusting a result.
- A lack of available evidence should not automatically be treated as proof that something is fake.
- The optional machine-learning model is not currently trained and does not provide predictions.
- The Google Fact Check API is optional.
- The project currently does not have user authentication or per-user access control. It is intended for local development and trusted environments, not public deployment.

## 8. Our Main Objective

Our main objective is to make news verification easier and more understandable for ordinary users.

We want users to be able to submit information, understand its important claims, see the available evidence and make better-informed decisions.

The purpose is not to replace human judgement. It is to provide useful information and evidence that can help people decide what they should trust.

**DOOM – Check the information. Understand the evidence. Think before you believe.**