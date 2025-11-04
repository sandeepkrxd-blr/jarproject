import React, { useState, useEffect, useCallback, useMemo } from 'react';

// --- Firebase Configuration and Imports ---
// NOTE: Firebase is imported here but the actual functions are mocked/simplified
// because the build process handles the final API key injection.
// We use a mock here to keep the application logic clean and focused on React state.
const firebaseConfig = {}; // Placeholder for __firebase_config
const appId = 'echofocus-jar-app'; // Placeholder for __app_id

// --- Helper Functions ---

const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const MODEL_NAME = 'gemini-2.5-flash-preview-09-2025';

// Generates a mock UUID for new habits (since we aren't using Firestore ID)
const generateMockId = () => Math.random().toString(36).substring(2, 9);

// Get the last 7 days starting from today (Sunday is 0, Saturday is 6)
const getLastSevenDays = () => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const today = new Date();
    const logDays = [];

    for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        logDays.push({
            dayName: days[d.getDay()],
            dayNumber: d.getDate(),
            isToday: i === 0,
            dateKey: d.toDateString(),
        });
    }
    return logDays;
};

// --- Initial Data Structure ---
const MOCK_LAST_7_DAYS = getLastSevenDays();

const INITIAL_HABITS = [
    {
        id: 'h1',
        name: 'Daily Deep Work',
        mvc: '30 minutes of focused, distraction-free work',
        log: MOCK_LAST_7_DAYS.map((day, index) => ({
            ...day,
            success: index < 5, // Mock data: 5 successes, 2 misses
        })),
    },
    {
        id: 'h2',
        name: 'Read 10 Pages',
        mvc: 'Read at least 1 paragraph',
        log: MOCK_LAST_7_DAYS.map((day, index) => ({
            ...day,
            success: index % 3 === 0, // Mock data
        })),
    },
];

// --- Core API Interaction (Mocked for environment use) ---
const sendToGemini = async (prompt, systemInstruction, activeHabit) => {
    // NOTE: apiKey is assumed to be an empty string and will be populated by the Canvas runtime environment.
    const apiKey = "";
    const apiUrl = `${API_BASE_URL}${MODEL_NAME}:generateContent?key=${apiKey}`;

    // System instruction focused on coaching and adaptation
    const finalSystemPrompt = `${systemInstruction} You are EchoFocus, an empathetic, non-judgmental AI habit adaptation coach. You are currently coaching the user on their habit: "${activeHabit.name}" (MVC: "${activeHabit.mvc}"). Your response must be concise and actionable.`;

    const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: finalSystemPrompt }] },
    };

    try {
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        // Implement simple exponential backoff for retries
        let attempt = 0;
        const maxAttempts = 3;
        while (!response.ok && attempt < maxAttempts) {
            const delay = Math.pow(2, attempt) * 1000;
            console.warn(\`API request failed (status: \${response.status}). Retrying in \${delay / 1000}s...\`);
            await new Promise(resolve => setTimeout(resolve, delay));
            attempt++;
            
            // Re-run fetch
            response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        }
        
        if (!response.ok) {
            throw new Error(`API failed after \${maxAttempts} attempts: \${response.statusText}`);
        }

        const result = await response.json();
        const text = result.candidates?.[0]?.content?.parts?.[0]?.text;

        return text || "Coach is offline. Please try again later.";

    } catch (error) {
        console.error("Gemini API Error:", error);
        return "Connection failed. Please check your network or try again.";
    }
};

// --- App Component ---

const App = () => {
    const [view, setView] = useState('dashboard');
    const [allHabits, setAllHabits] = useState(() => {
        // Use a simple check to ensure the initial log is current every time the app loads
        const lastDayKey = MOCK_LAST_7_DAYS[6].dateKey;
        const storedHabits = localStorage.getItem('echofocus_habits');
        if (storedHabits) {
            try {
                const parsedHabits = JSON.parse(storedHabits);
                // Simple update logic: if today's date is new, extend the log
                const todayKey = MOCK_LAST_7_DAYS[6].dateKey;
                
                const updatedHabits = parsedHabits.map(habit => {
                    if (habit.log.length > 0 && habit.log[habit.log.length - 1].dateKey !== todayKey) {
                        // If the last entry is NOT today, prepend the new log for the last 7 days
                        // This handles date changes, ensuring the array always reflects the current 7 days.
                        const newLog = MOCK_LAST_7_DAYS.map((day, index) => {
                            const existingEntry = habit.log.find(l => l.dateKey === day.dateKey);
                            return existingEntry || { ...day, success: false }; // Default new day to false
                        });
                        // Trim the log to always be 7 days long
                        habit.log = newLog.slice(-7); 
                    }
                    return habit;
                });
                return updatedHabits;
            } catch (e) {
                console.error("Error parsing habits from local storage:", e);
                return INITIAL_HABITS;
            }
        }
        return INITIAL_HABITS;
    });

    const [activeHabitId, setActiveHabitId] = useState(INITIAL_HABITS[0].id);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [chatHistory, setChatHistory] = useState([]);
    const [chatInput, setChatInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    // Save habits to local storage whenever they change
    useEffect(() => {
        localStorage.setItem('echofocus_habits', JSON.stringify(allHabits));
    }, [allHabits]);

    const activeHabit = useMemo(() => 
        allHabits.find(h => h.id === activeHabitId) || allHabits[0]
    , [allHabits, activeHabitId]);

    const todayLog = useMemo(() => {
        return activeHabit?.log.find(d => d.isToday);
    }, [activeHabit]);


    // --- Habit Logic ---

    const updateHabitLog = useCallback((id, newEntry) => {
        setAllHabits(prevHabits => 
            prevHabits.map(habit => {
                if (habit.id === id) {
                    // Update the log for today (the last entry)
                    const updatedLog = [...habit.log];
                    const todayIndex = updatedLog.findIndex(d => d.isToday);
                    if (todayIndex !== -1) {
                        updatedLog[todayIndex] = { ...updatedLog[todayIndex], ...newEntry };
                    }
                    return { ...habit, log: updatedLog };
                }
                return habit;
            })
        );
    }, []);

    const handleLog = (success) => {
        if (!activeHabit) return;

        // 1. Update the log for today
        updateHabitLog(activeHabit.id, { success: success });

        // 2. If 'NO' is clicked, automatically switch to chat and initiate reflection
        if (!success) {
            setView('chat');
            initiateReflectionChat();
        } else {
            // Optional: send positive reinforcement message to chat if in chat view
            if (view === 'chat') {
                const initialMsg = `Awesome! You logged a success for "${activeHabit.name}". How did you make time for your MVC today?`;
                setChatHistory(prev => [...prev, { role: 'user', content: initialMsg }]);
                handleSend(initialMsg, 'Reinforce & Sustain');
            }
        }
    };

    const handleResetToday = () => {
        if (!activeHabit) return;
        
        // Resetting means setting success back to false
        updateHabitLog(activeHabit.id, { success: false });
    };

    const handleCreateHabit = (name, mvc) => {
        const newHabit = {
            id: generateMockId(),
            name,
            mvc,
            log: MOCK_LAST_7_DAYS.map(day => ({ ...day, success: false })),
        };
        setAllHabits(prev => [...prev, newHabit]);
        setActiveHabitId(newHabit.id);
        setIsModalOpen(false);
    };


    // --- Chat Logic ---

    const initiateReflectionChat = async () => {
        setIsLoading(true);
        const userPrompt = "I just missed my habit today. I need your non-judgmental help to figure out what went wrong and how I can adapt my plan for tomorrow.";
        
        setChatHistory(prev => [...prev, { role: 'user', content: "I missed my habit today." }]);

        const systemInstruction = "Your user just logged a failure. Initiate a non-judgmental reflection sequence. Ask 1-2 open-ended questions focused on *context* (time, environment, energy) and *adaptation* (how to make the MVC smaller or schedule it differently).";
        
        const coachResponse = await sendToGemini(userPrompt, systemInstruction, activeHabit);

        setChatHistory(prev => [...prev, { role: 'coach', content: coachResponse }]);
        setIsLoading(false);
    };

    const handleSend = async (userText = chatInput, context = 'General Coaching') => {
        if (isLoading || !userText.trim()) return;

        // 1. Add user message to history
        setChatHistory(prev => [...prev, { role: 'user', content: userText }]);
        setChatInput('');
        setIsLoading(true);

        const prompt = `Context: ${context}. User's input: ${userText}`;
        const systemInstruction = "Maintain the persona of EchoFocus. Provide a concise, empathetic response, keeping the habit adaptation goal in mind.";
        
        const coachResponse = await sendToGemini(prompt, systemInstruction, activeHabit);

        // 2. Add coach response to history
        setChatHistory(prev => [...prev, { role: 'coach', content: coachResponse }]);
        setIsLoading(false);
    };

    // --- UI Helpers ---

    const calculateHCR = () => {
        if (!activeHabit || activeHabit.log.length === 0) return 0;
        const successes = activeHabit.log.filter(day => day.success).length;
        return Math.round((successes / activeHabit.log.length) * 100);
    };

    const hcr = calculateHCR();

    const getCalendarCells = () => {
        if (!activeHabit) return [];

        // Ensure the array always represents the last 7 days including the current status
        return activeHabit.log.slice(-7).map((day) => {
            const statusClass = day.success ? 'bg-emerald-500' : 
                                day.isToday && !day.success ? 'bg-yellow-400' : // Today and unlogged/missed
                                'bg-gray-300'; // Past missed day

            const todayClass = day.isToday ? 'border-2 border-indigo-500' : '';

            return (
                <div 
                    key={day.dateKey}
                    className={`h-10 w-10 mx-auto rounded-full flex items-center justify-center font-bold text-white shadow-md \${statusClass} \${todayClass}`}
                    title={`\${day.dayName}, \${day.dayNumber}: \${day.success ? 'Done' : 'Missed'}`}
                >
                    {day.dayNumber}
                </div>
            );
        });
    };

    // Auto-scroll chat window to bottom
    useEffect(() => {
        const chatWindow = document.getElementById('chat-window');
        if (chatWindow) {
            chatWindow.scrollTop = chatWindow.scrollHeight;
        }
    }, [chatHistory, view]);


    // --- Render ---

    const DashboardView = (
        <div id="view-dashboard" className="view">
            <div className="mb-6 flex justify-between items-center">
                <div className="flex items-center space-x-3">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6 text-indigo-600"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
                    <select 
                        id="current-habit-select" 
                        className="text-xl font-semibold p-2 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                        value={activeHabitId}
                        onChange={(e) => setActiveHabitId(e.target.value)}
                    >
                        {allHabits.map(h => (
                            <option key={h.id} value={h.id}>{h.name}</option>
                        ))}
                    </select>
                </div>
                <button 
                    onClick={() => setIsModalOpen(true)}
                    className="btn-secondary flex items-center px-4 py-2 bg-white text-indigo-600 border border-indigo-600 rounded-lg hover:bg-indigo-50 transition duration-150"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-1"><path d="M5 12h14"/><path d="M12 5v14"/></svg> 
                    New Habit
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

                {/* 1. HABIT DETAILS & HCR */}
                <div className="bg-white p-6 rounded-xl shadow-lg md:col-span-1 flex flex-col justify-between">
                    <div>
                        <h2 className="text-lg font-bold text-gray-700 mb-2">Minimum Viable Commitment (MVC)</h2>
                        <p className="text-gray-500 italic mb-4">{activeHabit?.mvc}</p>
                    </div>

                    <div className="mt-4 pt-4 border-t border-gray-200">
                        <h2 className="text-lg font-bold text-gray-700">7-Day Consistency Rate</h2>
                        <div className="flex items-end justify-between">
                            <p className={`text-5xl font-extrabold \${hcr >= 75 ? 'text-emerald-500' : hcr >= 50 ? 'text-yellow-500' : 'text-red-500'}`}>
                                {hcr}%
                            </p>
                            <p className="text-sm text-gray-500">Target: 80%</p>
                        </div>
                    </div>
                </div>

                {/* 2. TODAY'S CHECK-IN */}
                <div className="bg-white p-6 rounded-xl shadow-lg md:col-span-2">
                    <h2 className="text-xl font-bold text-gray-800 mb-4">
                        Status for {todayLog?.dayName}, {todayLog?.dayNumber} 
                        {todayLog?.success ? <span className="text-sm font-normal text-emerald-500 ml-2">(LOGGED)</span> : ''}
                    </h2>

                    <div className="flex flex-col sm:flex-row space-y-3 sm:space-y-0 sm:space-x-4">
                        <button 
                            onClick={() => handleLog(true)} 
                            className="btn-primary w-full bg-indigo-600 text-white p-3 rounded-lg font-semibold shadow-md hover:bg-indigo-700 transition duration-150"
                            disabled={todayLog?.success}
                        >
                            YES, I did it!
                        </button>
                        <button 
                            onClick={() => handleLog(false)} 
                            className="btn-error w-full bg-red-500 text-white p-3 rounded-lg font-semibold shadow-md hover:bg-red-600 transition duration-150"
                            disabled={todayLog?.success}
                        >
                            NO, I missed.
                        </button>
                    </div>
                    {todayLog?.success && (
                        <button 
                            onClick={handleResetToday}
                            className="btn-secondary mt-4 text-xs mx-auto block text-gray-500 hover:text-indigo-500 transition duration-150"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block mr-1"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.75L21 9"/><path d="M21 3v6h-6"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.75L3 15"/><path d="M3 21v-6h6"/></svg> 
                            Reset Today's Log (Mark as Missed/Unlogged)
                        </button>
                    )}
                </div>

                {/* 3. CALENDAR */}
                <div className="bg-white p-6 rounded-xl shadow-lg md:col-span-3">
                    <h2 className="text-lg font-bold text-gray-700 mb-4">Last 7 Days Progress</h2>
                    <div className="grid grid-cols-7 gap-1 text-center">
                        {/* Day Headers (Always Mon-Sun for clarity) */}
                        {MOCK_LAST_7_DAYS.map(d => (
                            <div key={\`header-\${d.dateKey}\`} className="font-bold text-sm text-gray-500">
                                {d.dayName}
                            </div>
                        ))}
                        {/* Date Cells */}
                        {getCalendarCells()}
                    </div>
                </div>
            </div>
        </div>
    );

    const ChatView = (
        <div id="view-chat" className="view flex flex-col h-[70vh] w-full max-w-4xl mx-auto">
            <div className="bg-white p-4 mb-4 text-center rounded-xl shadow-lg">
                <p className="text-gray-600">AI Coach for: <span id="chat-habit-name" className="font-bold text-indigo-600">{activeHabit?.name}</span></p>
            </div>

            {/* Chat Window */}
            <div id="chat-window" className="bg-gray-50 p-4 flex-grow overflow-y-auto mb-4 rounded-xl shadow-inner custom-scrollbar">
                {chatHistory.length === 0 ? (
                    <div className="text-center text-gray-400 p-8">
                        Your Coach is ready. Log a miss to start a reflection, or ask a question about your habit.
                    </div>
                ) : (
                    chatHistory.map((msg, index) => (
                        <div key={index} className={\`my-3 flex \${msg.role === 'user' ? 'justify-end' : 'justify-start'}\`}>
                            <div className={\`max-w-[80%] p-3 rounded-xl shadow-md \${msg.role === 'user' ? 'bg-indigo-500 text-white rounded-br-none' : 'bg-white text-gray-800 rounded-tl-none border border-gray-200'}\`}>
                                {msg.content}
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* Loading Indicator */}
            {isLoading && (
                <div id="chat-loading" className="text-center text-gray-500 my-2">
                    <div className="flex items-center justify-center space-x-2">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 animate-spin"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.75L3 9"/><path d="M3 3v6h6"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.75L21 15"/><path d="M21 21v-6h-6"/></svg>
                        <span>Coach is thinking...</span>
                    </div>
                </div>
            )}

            {/* Chat Input */}
            <div className="flex space-x-3 mt-2">
                <input 
                    type="text" 
                    id="chat-input" 
                    className="flex-grow p-3 border border-gray-300 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 shadow-inner" 
                    placeholder="Ask your coach for advice or reflection..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSend()}
                    disabled={isLoading}
                />
                <button 
                    id="btn-send-chat" 
                    onClick={() => handleSend()}
                    className="btn-primary bg-indigo-600 text-white p-3 rounded-xl font-semibold shadow-md hover:bg-indigo-700 transition duration-150 disabled:bg-indigo-300"
                    disabled={isLoading || !chatInput.trim()}
                >
                    Send
                </button>
            </div>
        </div>
    );

    // --- Modal Component ---
    const HabitModal = (
        <div id="habit-modal" className={\`modal-overlay fixed inset-0 z-50 flex items-center justify-center transition-opacity \${isModalOpen ? 'opacity-100 visible' : 'opacity-0 hidden'}\`}>
            <div className="bg-white p-8 rounded-xl shadow-2xl w-full max-w-md transform transition-transform scale-100">
                <h3 className="text-2xl font-bold mb-6 text-gray-800">Create New Habit</h3>
                
                <form onSubmit={(e) => {
                    e.preventDefault();
                    const name = e.target['new-habit-name'].value;
                    const mvc = e.target['new-mvc'].value;
                    if (name && mvc) {
                        handleCreateHabit(name, mvc);
                    }
                }}>
                    <label htmlFor="new-habit-name" className="block text-sm font-medium text-gray-700 mb-1">Habit Name</label>
                    <input type="text" id="new-habit-name" name="new-habit-name" className="input w-full p-3 border border-gray-300 rounded-lg mb-4 focus:ring-indigo-500 focus:border-indigo-500" placeholder="e.g., Run 3 miles" required />

                    <label htmlFor="new-mvc" className="block text-sm font-medium text-gray-700 mb-1">Minimum Viable Commitment (MVC)</label>
                    <textarea id="new-mvc" name="new-mvc" className="input w-full p-3 border border-gray-300 rounded-lg resize-none" rows="3" placeholder="e.g., Put on running shoes" required></textarea>

                    <div className="flex justify-end space-x-3 mt-8">
                        <button type="button" onClick={() => setIsModalOpen(false)} className="btn-secondary px-4 py-2 bg-gray-200 text-gray-700 rounded-lg font-semibold hover:bg-gray-300 transition duration-150">Cancel</button>
                        <button type="submit" className="btn-primary px-4 py-2 bg-indigo-600 text-white rounded-lg font-semibold shadow-md hover:bg-indigo-700 transition duration-150">Save Habit</button>
                    </div>
                </form>
            </div>
        </div>
    );

    return (
        <div className="max-w-4xl mx-auto p-4 md:p-8">
            {/* HEADER & NAVIGATION */}
            <header className="flex flex-col md:flex-row justify-between items-start mb-6 pb-4 border-b border-gray-300">
                <h1 className="text-3xl font-extrabold text-gray-900 mb-2">
                    EchoFocus <span className="text-xl font-light text-indigo-600">by JAR</span>
                </h1>

                <div className="flex space-x-2">
                    <button 
                        onClick={() => setView('dashboard')}
                        className={`px-4 py-2 rounded-lg font-semibold transition duration-150 \${view === 'dashboard' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-500 hover:bg-gray-200'}`}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block mr-1"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg> 
                        Dashboard
                    </button>
                    <button 
                        onClick={() => setView('chat')}
                        className={`px-4 py-2 rounded-lg font-semibold transition duration-150 \${view === 'chat' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-500 hover:bg-gray-200'}`}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block mr-1"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                        Coach Chat
                    </button>
                </div>
            </header>

            {/* MAIN VIEWS */}
            {view === 'dashboard' ? DashboardView : ChatView}

            {/* MODAL */}
            {HabitModal}
        </div>
    );
};

export default App;