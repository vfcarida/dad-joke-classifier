Project: Dad Joke Classifier (Multimodal AI + Machine Learning Comedy Judge on Amazon Bedrock)

1\. TEAM, LOGISTICS \& GOVERNANCE (FILL ONLY THESE ITEMS)

TEAM\_NAME: "{{Blue Team}}"



TEAM\_REPRESENTATIVE: "{{Blue Team}}"



GITHUB\_PUBLIC\_REPO\_URL: "https://github.com/vfcarida/dad-joke-classifier"



2\. OFFICIAL CHALLENGE INPUTS (LOCKED FROM STAGE)

PROJECT\_NAME: "Dad Joke Classifier"



OFFICIAL\_SURPRISE\_PROMPT: """

Developers will work in teams to build something unconventional and entertaining in a technically novel way. Each team must use one Amazon Device as part of their application and incorporate at least one AWS service.

"""



REQUIRED\_AMAZON\_DEVICE: "DUAL AMAZON DEVICES: Bee Frontier Edition (Wearable AI capturing live spoken joke transcripts hands-free via bee stream webhook) + Amazon Fire TV Stick 4K Max 16GB Wi-Fi 6E (Fire OS 8 running fullscreen 10-foot /tv Dad Joke Classifier Arena \& Live ML Scoreboard in Amazon Silk Browser)"



DEVICE\_SPECIFIC\_REQUIREMENTS: """



Bee Frontier Edition deletes raw audio after insights and streams TEXT transcripts (utterance.text, utterance.speaker, timestamp) via POST /api/device/bee-webhook. Support flexible JSON extraction plus 1-click simulated Bee joke buttons for stage safety.



Pair Bee's spoken joke text with a REAL-TIME Web Audio API Room Acoustic Feature Extractor (AnalyserNode FFT/dB) in frontend/ capturing 4 seconds post-punchline (peak\_db, avg\_db, laugh\_burst\_count, groan\_energy, awkward\_silence\_seconds, waveform\_samples) PLUS 4 one-click acoustic reaction presets (Roaring Laugh, Collective Dad Groan, Pity Chuckle, Dead Silence Crickets) for noisy-stage safety.



Fire TV Stick 4K Max runs Fire OS 8 (Android-based, NOT Vega OS 2.0): deliver a zero-chrome fullscreen 16:9 10-foot /tv route navigable via Fire TV D-pad remote (Arrow keys, Enter, Back) in Amazon Silk Browser with synthesized Web Audio SFX (applause, rimshot, groan horn, crickets, gong). Do NOT generate Vega OS .vpkg packages.

"""



FINAL\_JUDGING\_WEIGHTS\_AND\_SPECIAL\_RULES: """

Official Scoring Categories (100 pts total | Build Window: 12:30 PM - 4:25 PM PT | Code Freeze target: 3:50 PM PT):



Unconventional creativity (35 pts): Originality and audacity — playful disregard for the obvious use case.



Technical novelty (30 pts): Inventive, technically surprising combination of Amazon Device(s) + real AI \& Machine Learning on Amazon Bedrock.



Entertainment excellence (25 pts): Delight, humor, and wow factor of the live pitch and demo.



Device and service integration (10 pts): Amazon Devices and AWS services are essential, not bolted on.



Official Rules Tie-Breaker #1: Quality of implementation, code craftsmanship, effective use \& representation of AWS services. Public GitHub repo, English only, .kiro/ committed at root, MIT license, open-source disclosure required.

"""



PITCH\_TIME\_LIMIT\_SECONDS: "120"



3\. STRATEGIC MODE \& AI/ML CORE ON AMAZON BEDROCK

NARRATIVE\_MODE: "C\_HYBRID\_DELIGHT\_PLUS\_VALUE"



CORE\_AI\_ML\_ARCHITECTURE\_ON\_BEDROCK: """

True 3-Layer Machine Learning + Agentic AI Pipeline on Amazon Bedrock (NOT a simple prompt wrapper):



REAL ML VECTOR CLASSIFIER (Bedrock Embeddings + Cosine/Softmax + k-NN + Online Learning):



Embeds spoken jokes into 1024-dim vectors using Amazon Nova Multimodal Embeddings (amazon.nova-2-multimodal-embeddings-v1:0, embeddingPurpose: CLASSIFICATION, via direct boto3 invoke\_model — NEVER LangChain BedrockEmbeddings; fallback 1: amazon.titan-embed-text-v2:0; fallback 2: deterministic local 1024-dim vector projection).



Runs pure NumPy ML math: Cosine Similarity + Temperature-Scaled Softmax across 5 humor class centroids (CERTIFIED\_DAD\_PUN, GROAN\_WORDPLAY, AWS\_CLOUD\_DAD\_JOKE, OBSERVATIONAL\_STANDUP, NON\_JOKE\_ANTI\_JOKE) + k-NN Cliche Similarity Detector against a labeled dad-joke corpus to measure originality vs cliche.



Real-Time Online ML Learning: Live crowd/remote feedback (DAD\_APPROVED / NOT\_A\_DAD\_JOKE) updates class prototype centroids and vector memory live between rounds (zero-retraining adaptive ML).



MULTIMODAL ACOUSTIC + TEXT FUSION MODEL:



Fuses ML dad\_joke\_probability (0-100%) + Nova 2 Lite Text Wit Score (0-50) + Real Room Acoustic Score (0-50) via deterministic scoring rules to produce Final Score (0-100) and verdicts: CERTIFIED\_DAD\_JOKE\_GOLD, PEAK\_GROAN\_ACHIEVED, PITY\_LAUGH\_DETECTED, UNDERAPPRECIATED\_GENIUS, CRICKETS\_BOMB, or HOOKED\_OFF\_STAGE.



AGENTIC MULTI-MODEL ORCHESTRATION + SAFETY (Strands Agents on Bedrock AgentCore):



us.amazon.nova-2-lite-v1:0 (Bedrock Converse API): fast pun/setup/punchline dissection \& Text Wit scoring.



us.anthropic.claude-sonnet-4-6 (Bedrock Converse API): stand-up roast, ML verdict explanation \& upgraded punchline.



Amazon Bedrock AgentCore Memory: tracks comedian streaks, repeated pun themes, and room taste across rounds.



Amazon Bedrock Guardrails: live PG-13 stage bouncer (guardrail\_intervened + guardrail\_redact\_input=True).

"""



VERIFIED\_REAL\_WORLD\_STATS\_TO\_CITE: """

Highlight live ML \& AWS telemetry on stage (never invent external stats): 1024-dim Bedrock embedding cosine confidence, 5-class ML probability bars, k-NN cliche similarity %, real room peak dB \& awkward silence seconds, live online centroid version counter, AgentCore Memory hits, and Bedrock latency (ms).

"""



4\. TWO MODES IN ONE ENGINE + 3-STEP HERO DEMO

VIEW\_1\_PERSONA\_AND\_VALUE: "Dad Joke Classifier — Phones-Down AI/ML Comedy Club \& Groan-O-Meter (Fire TV 10-Foot Experience): Friends put phones away and tell dad jokes near Bee Frontier. Bee captures the joke while our live Room-Acoustic Meter measures real laughs, collective groans, or awkward silence. Amazon Bedrock runs a 1024-dim Embedding ML Classifier + k-NN Cliche Detector + Multi-Model Strands Agent to score the joke, display live ML probability bars on Fire TV, play comedy SFX, learn room taste online, and eject NSFW jokes via Bedrock Guardrails."



VIEW\_2\_PERSONA\_AND\_VALUE: "Behind the Comedy: Live Keynote \& Audience Sentiment Classifier (B2B Enterprise Mode): One toggle switches the EXACT SAME Bee speech stream + Room Acoustic Feature Extractor + Bedrock Embeddings ML Classifier + AgentCore pipeline into a live speaker/keynote engagement \& topic-resonance monitor for events like AWS re:Invent."



HERO\_DEMO\_JOURNEY\_3\_STEPS: """

Step 1 (Live Dad Joke + Real Room Sound + ML Probability Bars on Fire TV): Tell a short AWS Dad Joke near Bee Frontier (or click Demo Scenario 1) -> 4-second Room-Acoustic Meter records audience laugh/groan/silence -> Bedrock Nova Multimodal Embeddings computes 5-class ML probabilities + k-NN cliche score -> Nova 2 Lite + Claude Sonnet 4.6 fuse text + room audio -> Fire TV blasts 0-100 Dad-O-Meter, 5-class ML chart, sound waveform, verdict stamp, and synthesized SFX. Click Teach the Model (Online ML Update) to watch the centroid version increment live.

Step 2 (Compounding Memory + Guardrail Stage Bouncer): Tell Joke #2 on a repeated cloud theme -> AgentCore Memory + k-NN Detector visibly flag repeat cloud pun (-5 cliche penalty) and Claude Sonnet 4.6 delivers an upgraded punchline. Then click Scenario 3 (NSFW/Heckler Test) -> Amazon Bedrock Guardrail triggers crimson spotlight HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL + gong SFX while Turn 4 keeps working cleanly.

Step 3 (B2B Keynote Flip + AWS Live ML \& Engine Inspector): Toggle View 2 (Keynote Sentiment Classifier B2B) to show instant enterprise reuse -> open AWS Live ML \& Engine Inspector drawer showing 1024-dim Bedrock embedding telemetry, cosine softmax scores, multi-model routing (Nova 2 Lite + Claude Sonnet 4.6), Strands tool JSON traces, AgentCore Memory hits, Guardrail trace, and Zero-Rewrite AWS Enterprise Scale Path.

"""



5\. PRE-CONFIGURED ENVIRONMENT \& TECH DEFAULTS

AWS\_REGION: "us-east-1"



AWS\_PROFILE\_OR\_ACCOUNT\_NOTE: "Default AWS CLI profile configured for us-east-1 (update if hackathon assigns a dedicated sandbox AWS account)"



BACKEND\_LANGUAGE: "python"



VOICE\_ENABLED: "false"



LEAD\_WORKSTATION\_OS: "Windows 11 (PowerShell, Python 3.12.10, uv 0.13.10, Node.js v24.16.0, Git 2.50.1, AWS CLI 2.42.5)"



TEAM\_OS\_COMPATIBILITY: "Cross-platform required (Windows 11 + macOS/Linux teammates): NEVER use python3 or bash-only .sh scripts; use python or uv run python, UTF-8 file I/O (encoding='utf-8'), and cross-platform Python/Node scripts."



KIRO\_MCP\_SETUP: "Managed AWS MCP Server (Agent Toolkit for AWS) + installed Kiro skills (amazon-bedrock, agentcore, amplify) are active. Do NOT add conflicting aws-knowledge-mcp-server or aws-api-mcp-server."

