"""The five demo videos, scene by scene. Every claim on screen must be true of the build being shown.

Clip times are seconds into the raw takes record.py writes; after re-recording, check the frame sheets.
"""

WIDE = (1920, 1080)
TALL = (1080, 1920)


def phone(take, start=0.0, speed=1.0, label=None):
    spec = {"clip": f"../raw/{take}.mp4", "from": start, "speed": speed}
    if label:
        spec["label"] = label
    return spec


def title(kicker, headline, sub, seconds=3.0):
    return {"type": "title", "duration": seconds, "kicker": kicker, "title": headline, "sub": sub}


def app(kicker, headline, sub, seconds, take, start=0.0, speed=1.0):
    return {
        "type": "app",
        "duration": seconds,
        "kicker": kicker,
        "title": headline,
        "sub": sub,
        "phone": phone(take, start, speed),
    }


def trio(kicker, headline, seconds, *phones):
    return {"type": "trio", "duration": seconds, "kicker": kicker, "title": headline, "phones": list(phones)}


def rows(kicker, headline, seconds, *items):
    return {"type": "list", "duration": seconds, "kicker": kicker, "title": headline, "items": list(items)}


def end(sub, seconds=4.0):
    return {"type": "end", "duration": seconds, "kicker": "FitLog", "title": "Train. Eat. Track. Grow.", "sub": sub}


# Walkthroughs: one job each, at a pace a first-time viewer can follow.
TRAIN = [
    title("Walkthrough 1", "Train", "Start today’s session, log it, and see what changed."),
    app("Today", "The plan is waiting", "Your next session, protein and body weight on one screen.", 5.5, "today"),
    app("Log", "A set in one tap", "Weight and reps arrive filled in. Beat your best and it says so.", 9.5, "logger", 1.0),
    app("Rest", "The timer runs itself", "Add time, or end the rest and go again.", 8.0, "logger", 10.5),
    app("Finish", "See what you did", "Sets, volume and the muscles you worked.", 9.5, "summary", 6.6),
    app("Progress", "Records you can see", "Best lifts and weekly volume, from your own history.", 10.0, "progress", 10.5),
    end("Next: food and body goals."),
]

FOOD = [
    title("Walkthrough 2", "Eat and measure", "Meals against your targets, and the weight trend they move."),
    app("Today", "What is left today", "Protein to go, at a glance.", 5.0, "today"),
    app("Food", "The day in one card", "Calories, protein, carbs and fat against your targets.", 8.0, "food", 1.0),
    app("Progress", "The trend, not the noise", "Daily weigh-ins with a seven-day average.", 9.0, "body", 9.0),
    end("Next: running a gym."),
]

GYM = [
    title("Walkthrough 3", "Run the gym", "The owner’s day: visits, dues and who to call."),
    app("Today", "What needs you now", "Visits, money due and collections.", 6.5, "owner-today", 0.5),
    app("Members", "Everyone in one list", "Search, filter and open any membership.", 5.0, "owner-members"),
    app("Visits", "Who came in", "Mark a visit in a tap, even with no signal.", 5.0, "owner-visits"),
    app("Money", "Payments and dues", "Every payment recorded, every due visible.", 5.0, "owner-money"),
    app("Calls", "Who to call", "Renewals and members who have stopped coming.", 8.0, "owner-calls", 0.8),
    app("Reports", "The numbers", "Active members, visits, collections and dues.", 5.0, "owner-reports"),
    app("Members see", "Their own gym card", "Membership and check-in, on their phone.", 7.0, "gymcard", 3.0),
    end("One app for the member and the gym."),
]

INTRO = [
    title("Introducing", "FitLog", "Train. Eat. Track. Grow.", 3.0),
    app("Today", "Know what’s next", "Your plan, your protein, your weight.", 4.5, "today"),
    app("Train", "Log it in one tap", "And know the moment you beat your best.", 8.0, "logger", 1.5),
    app("Finish", "See the work", "Volume and muscles, the moment you finish.", 5.5, "summary", 9.5),
    app("Eat", "Stay on target", "Meals against calories and protein.", 4.5, "food", 0.5),
    app("Progress", "Watch it move", "Lifts, records and weekly volume.", 6.0, "progress", 14.5),
    trio(
        "For gyms too",
        "It runs the front desk",
        6.0,
        phone("owner-today", 1.0, label="Today"),
        phone("owner-members", 1.0, label="Members"),
        phone("owner-money", 1.0, label="Money"),
    ),
    end("For the lifter and the gym."),
]

PITCH = [
    title("Product pitch", "FitLog", "One app for the person lifting and the gym they lift in.", 4.5),
    rows(
        "The problem",
        "Fitness is scattered",
        10.0,
        "The workout is in a notes app, if anywhere.",
        "Food lives in a second app. Progress is a guess.",
        "Small gyms run on paper registers and chat messages.",
        "Nobody notices who quietly stopped coming.",
    ),
    rows(
        "The idea",
        "One record, two views",
        8.5,
        "Members train, eat and track in one place.",
        "Gyms run members, plans, dues and visits.",
        "A member’s training and food are never shown to the gym.",
    ),
    trio(
        "For members",
        "Train, eat, see it move",
        7.0,
        phone("today", 0.5, label="Today"),
        phone("logger", 2.0, label="Train"),
        phone("food", 0.5, label="Eat"),
    ),
    app("The core", "The set takes one tap", "Weight and reps arrive filled in. A new record is celebrated.", 9.0, "logger", 1.5),
    app("The payoff", "Effort you can see", "Volume, records and muscles worked.", 7.0, "summary", 9.0),
    app("Over weeks", "A trend worth opening", "Lifts, records and weekly volume.", 8.0, "progress", 13.0),
    trio(
        "For gym owners",
        "The front desk in a pocket",
        7.0,
        phone("owner-today", 1.0, label="Today"),
        phone("owner-members", 1.0, label="Members"),
        phone("owner-money", 1.0, label="Money"),
    ),
    app("Retention", "Know who to call", "Renewals due and members going quiet, before they leave.", 7.5, "owner-calls", 0.8),
    rows(
        "Built for the gym floor",
        "Designed for real conditions",
        9.0,
        "Workouts log offline and sync later.",
        "Gym visits and payments work offline too.",
        "Bring your history in from a file.",
        "Dark first, big targets, one loud action a screen.",
    ),
    rows(
        "Where it stands",
        "Built, not yet released",
        9.0,
        "A working member app on Android today.",
        "Gym tools are built and ready for a first pilot.",
        "Next: a store release for members, then a five-gym pilot.",
    ),
    end("The member’s log and the gym’s register, together.", 5.0),
]

VIDEOS = {
    "fitlog-walkthrough-1-train": (WIDE, TRAIN),
    "fitlog-walkthrough-2-food": (WIDE, FOOD),
    "fitlog-walkthrough-3-gym": (WIDE, GYM),
    "fitlog-intro-16x9": (WIDE, INTRO),
    "fitlog-intro-9x16": (TALL, INTRO),
    "fitlog-pitch": (WIDE, PITCH),
}
