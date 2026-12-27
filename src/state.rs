use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};
use tokio::sync::{broadcast, RwLock};
use uuid::Uuid;

use crate::{
    auth::hash_password,
    models::{Assignment, CoachNotification, Database, Exercise, Role, Routine, Session, User},
};

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<RwLock<Database>>,
    pub sessions: Arc<RwLock<HashMap<String, Session>>>,
    pub db_path: PathBuf,
    pub tx: broadcast::Sender<CoachNotification>,
}

impl AppState {
    pub fn load_or_init(db_path: impl Into<PathBuf>) -> Self {
        let path = db_path.into();
        let data = if path.exists() {
            fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<Database>(&raw).ok())
                .unwrap_or_else(seed_database)
        } else {
            let seeded = seed_database();
            let _ = save_to_disk(&path, &seeded);
            seeded
        };

        let (tx, _rx) = broadcast::channel(64);
        Self {
            db: Arc::new(RwLock::new(data)),
            sessions: Arc::new(RwLock::new(HashMap::new())),
            db_path: path,
            tx,
        }
    }

    pub async fn persist(&self) {
        let snapshot = self.db.read().await.clone();
        let _ = save_to_disk(&self.db_path, &snapshot);
    }
}

fn save_to_disk(path: &Path, db: &Database) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let raw = serde_json::to_string_pretty(db)?;
    fs::write(path, raw)
}

fn make_user(
    id: &str,
    username: &str,
    name: &str,
    email: &str,
    role: Role,
    plain_password: &str,
    goal: &str,
    level: &str,
    streak_days: u32,
    weekly_completed: u32,
    weekly_target: u32,
    initials: &str,
) -> User {
    let salt = Uuid::new_v4().to_string();
    let password_hash = hash_password(&salt, plain_password);
    User {
        id: id.into(),
        username: username.into(),
        name: name.into(),
        email: email.into(),
        role,
        password_salt: salt,
        password_hash,
        goal: goal.into(),
        level: level.into(),
        streak_days,
        weekly_completed,
        weekly_target,
        avatar_initials: initials.into(),
        phone: String::new(),
        address: String::new(),
        photo_url: String::new(),
        status: "active".into(),
    }
}

fn seed_database() -> Database {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let users = vec![
        make_user(
            "coach-tsalinas",
            "tsalinas",
            "Tayron Salinas",
            "tsalinas@profit.gym",
            Role::Coach,
            "210391",
            "Dirección y seguimiento",
            "Entrenador personal",
            0,
            0,
            0,
            "TS",
        ),
        make_user(
            "stu-jperez",
            "jperez",
            "Juan Pérez",
            "jperez@correo.com",
            Role::Student,
            "1234",
            "Hipertrofia y fuerza",
            "Intermedio",
            4,
            2,
            5,
            "JP",
        ),
        make_user(
            "stu-1",
            "vrios",
            "Valentina Ríos",
            "valentina@correo.com",
            Role::Student,
            "Alumno2026!",
            "Hipertrofia y fuerza",
            "Intermedio",
            12,
            4,
            5,
            "VR",
        ),
        make_user(
            "stu-2",
            "mnavarro",
            "Mateo Navarro",
            "mateo@correo.com",
            Role::Student,
            "Alumno2026!",
            "Recomposición corporal",
            "Principiante",
            6,
            3,
            4,
            "MN",
        ),
        make_user(
            "stu-3",
            "cduarte",
            "Camila Duarte",
            "camila@correo.com",
            Role::Student,
            "Alumno2026!",
            "Resistencia y movilidad",
            "Avanzado",
            19,
            5,
            5,
            "CD",
        ),
    ];

    let exercises = vec![
        Exercise {
            id: "ex-press".into(),
            name: "Press de banca con mancuernas".into(),
            category: "Fuerza · Empuje".into(),
            primary_muscles: vec!["chest".into()],
            secondary_muscles: vec!["shoulders".into(), "triceps".into()],
            sets: 4,
            reps: "10-12".into(),
            rest_seconds: 90,
            benefit: "Desarrolla fuerza y masa pectoral con mayor rango articular que la barra.".into(),
            cues: vec![
                "Escápulas retraídas contra el banco.".into(),
                "Desciende en 2 segundos controlando codos a 45°.".into(),
                "Empuja firme sin bloquear violentamente los codos.".into(),
            ],
            frames: vec!["/assets/exercises/bench-0.jpg".into(), "/assets/exercises/bench-1.jpg".into()],
            video_url: None,
            calories_est: 58,
        },
        Exercise {
            id: "ex-squat".into(),
            name: "Sentadilla con barra".into(),
            category: "Fuerza · Pierna".into(),
            primary_muscles: vec!["quads".into(), "glutes".into()],
            secondary_muscles: vec!["hamstrings".into(), "core".into(), "lower_back".into()],
            sets: 4,
            reps: "8-10".into(),
            rest_seconds: 120,
            benefit: "Potencia fuerza total del tren inferior, estabilidad central y gasto metabólico.".into(),
            cues: vec![
                "Pies al ancho de hombros, puntas ligeramente afuera.".into(),
                "Inhala y activa el abdomen antes de bajar.".into(),
                "Empuja el piso con todo el pie al subir.".into(),
            ],
            frames: vec!["/assets/exercises/squat-0.jpg".into(), "/assets/exercises/squat-1.jpg".into()],
            video_url: None,
            calories_est: 84,
        },
        Exercise {
            id: "ex-pullup".into(),
            name: "Dominadas estrictas".into(),
            category: "Fuerza · Tracción".into(),
            primary_muscles: vec!["lats".into(), "upper_back".into()],
            secondary_muscles: vec!["biceps".into(), "core".into()],
            sets: 3,
            reps: "8-10".into(),
            rest_seconds: 90,
            benefit: "Construye espalda en V, fuerza de agarre y salud postural de los hombros.".into(),
            cues: vec![
                "Inicia deprimiendo las escápulas antes de flexionar codos.".into(),
                "Lleva el pecho hacia la barra sin balanceo.".into(),
                "Controla el descenso completo hasta extender brazos.".into(),
            ],
            frames: vec!["/assets/exercises/pullup-0.jpg".into(), "/assets/exercises/pullup-1.jpg".into()],
            video_url: None,
            calories_est: 62,
        },
        Exercise {
            id: "ex-deadlift".into(),
            name: "Peso muerto rumano".into(),
            category: "Fuerza · Cadena posterior".into(),
            primary_muscles: vec!["hamstrings".into(), "glutes".into()],
            secondary_muscles: vec!["lower_back".into(), "forearms".into(), "upper_back".into()],
            sets: 4,
            reps: "8-10".into(),
            rest_seconds: 120,
            benefit: "Fortalece la cadena posterior, protege la zona lumbar y mejora la postura.".into(),
            cues: vec![
                "Mantén la barra rozando muslos y espinillas.".into(),
                "Bisagra de cadera llevando glúteos hacia atrás.".into(),
                "Columna neutra durante todo el recorrido.".into(),
            ],
            frames: vec!["/assets/exercises/deadlift-0.jpg".into(), "/assets/exercises/deadlift-1.jpg".into()],
            video_url: None,
            calories_est: 79,
        },
        Exercise {
            id: "ex-ohp".into(),
            name: "Press militar de pie".into(),
            category: "Fuerza · Hombros".into(),
            primary_muscles: vec!["shoulders".into()],
            secondary_muscles: vec!["triceps".into(), "core".into()],
            sets: 3,
            reps: "10".into(),
            rest_seconds: 75,
            benefit: "Estabilidad escapular, fuerza vertical y volumen en deltoides anterior y medio.".into(),
            cues: vec![
                "Glúteos y abdomen firmes para evitar hiperextender.".into(),
                "Alinea muñecas sobre codos.".into(),
                "Empuja vertical cerca de la línea facial.".into(),
            ],
            frames: vec!["/assets/exercises/ohp-0.jpg".into(), "/assets/exercises/ohp-1.jpg".into()],
            video_url: None,
            calories_est: 48,
        },
        Exercise {
            id: "ex-plank".into(),
            name: "Plancha frontal activa".into(),
            category: "Core · Estabilidad".into(),
            primary_muscles: vec!["core".into()],
            secondary_muscles: vec!["shoulders".into(), "glutes".into()],
            sets: 3,
            reps: "45 seg".into(),
            rest_seconds: 45,
            benefit: "Refuerza la faja abdominal profunda y mejora la transferencia de fuerza.".into(),
            cues: vec![
                "Codos bajo los hombros y pelvis en ligera retroversión.".into(),
                "Respira profundo manteniendo tensión abdominal.".into(),
                "Evita dejar caer la cadera.".into(),
            ],
            frames: vec!["/assets/exercises/plank-0.jpg".into(), "/assets/exercises/plank-1.jpg".into()],
            video_url: None,
            calories_est: 32,
        },
    ];

    let routines = vec![
        Routine {
            id: "rt-upper".into(),
            title: "Tren superior · Fuerza controlada".into(),
            focus: "Pecho, espalda y hombros".into(),
            duration_min: 48,
            difficulty: "Intermedio".into(),
            description: "Sesión equilibrada de empuje y tracción para ganar fuerza estructural y postura.".into(),
            target_muscles: vec!["chest".into(), "lats".into(), "upper_back".into(), "shoulders".into(), "core".into()],
            benefits: vec![
                "Equilibrio muscular entre pecho y espalda.".into(),
                "Mejora estabilidad escapular y fuerza de agarre.".into(),
                "Alto estímulo hipertrófico con bajo estrés articular.".into(),
            ],
            exercises: vec!["ex-press".into(), "ex-pullup".into(), "ex-ohp".into(), "ex-plank".into()],
            created_by: "coach-1".into(),
        },
        Routine {
            id: "rt-lower".into(),
            title: "Tren inferior · Potencia y glúteo".into(),
            focus: "Cuádriceps, glúteos e isquios".into(),
            duration_min: 52,
            difficulty: "Intermedio".into(),
            description: "Enfoque compuesto en sentadilla y bisagra de cadera para fuerza real y firmeza.".into(),
            target_muscles: vec!["quads".into(), "glutes".into(), "hamstrings".into(), "lower_back".into(), "core".into()],
            benefits: vec![
                "Incrementa fuerza en piernas y potencia de cadera.".into(),
                "Protege rodillas y columna lumbar.".into(),
                "Eleva el gasto calórico durante y después de entrenar.".into(),
            ],
            exercises: vec!["ex-squat".into(), "ex-deadlift".into(), "ex-plank".into()],
            created_by: "coach-1".into(),
        },
        Routine {
            id: "rt-full".into(),
            title: "Cuerpo completo · Base atlética".into(),
            focus: "Fuerza integral".into(),
            duration_min: 44,
            difficulty: "Principiante".into(),
            description: "Rutina esencial que activa los principales grupos musculares en menos de 45 minutos.".into(),
            target_muscles: vec!["chest".into(), "quads".into(), "glutes".into(), "lats".into(), "core".into()],
            benefits: vec![
                "Excelente para construir constancia semanal.".into(),
                "Activa cadena anterior, posterior y core.".into(),
                "Mejora capacidad cardiovascular y tonicidad.".into(),
            ],
            exercises: vec!["ex-squat".into(), "ex-press".into(), "ex-pullup".into(), "ex-plank".into()],
            created_by: "coach-1".into(),
        },
    ];

    let assignments = vec![
        Assignment {
            id: "asg-1".into(),
            student_id: "stu-1".into(),
            student_name: "Valentina Ríos".into(),
            routine_id: "rt-upper".into(),
            routine_title: "Tren superior · Fuerza controlada".into(),
            assigned_date: today.clone(),
            coach_note: "Prioriza controlar la fase excéntrica en el press y en cada dominada.".into(),
            status: "pending".into(),
            progress_pct: 25,
            completed_at: None,
        },
        Assignment {
            id: "asg-2".into(),
            student_id: "stu-2".into(),
            student_name: "Mateo Navarro".into(),
            routine_id: "rt-full".into(),
            routine_title: "Cuerpo completo · Base atlética".into(),
            assigned_date: today.clone(),
            coach_note: "Carga moderada, cuida la profundidad y la espalda neutra.".into(),
            status: "pending".into(),
            progress_pct: 0,
            completed_at: None,
        },
        Assignment {
            id: "asg-3".into(),
            student_id: "stu-3".into(),
            student_name: "Camila Duarte".into(),
            routine_id: "rt-lower".into(),
            routine_title: "Tren inferior · Potencia y glúteo".into(),
            assigned_date: today,
            coach_note: "Buen ritmo en descansos de 90-120s.".into(),
            status: "completed".into(),
            progress_pct: 100,
            completed_at: Some("08:42".into()),
        },
    ];

    let notifications = vec![CoachNotification {
        id: "ntf-1".into(),
        assignment_id: "asg-3".into(),
        student_id: "stu-3".into(),
        student_name: "Camila Duarte".into(),
        routine_title: "Tren inferior · Potencia y glúteo".into(),
        summary: "Completó 11/11 series · 54 min · 3,420 kg movilizados.".into(),
        duration_min: 54,
        total_volume_kg: 3420.0,
        sets_completed: 11,
        perceived_effort: 8,
        student_note: "Sensaciones sólidas en sentadilla, subí 5 kg en la última serie.".into(),
        created_at: "Hoy, 08:42".into(),
        read: false,
    }];

    Database {
        users,
        exercises,
        routines,
        assignments,
        notifications,
    }
}
