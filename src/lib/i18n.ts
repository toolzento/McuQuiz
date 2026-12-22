import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  en: {
    translation: {
      nav: {
        home: 'Arena',
        play: 'Quiz Modes',
        daily: 'Daily & Spin',
        leaderboard: 'Rankings',
        multiplayer: '1v1 Battle',
        social: 'Friends',
        tournaments: 'Tournaments',
        submit: 'Submit Quiz',
        profile: 'Profile',
        admin: 'Admin',
      },
      hero: {
        title: 'Prove you know cinema frame by frame.',
        subtitle:
          'Play five distinct movie trivia modes, challenge friends live in 1v1 rooms, climb seasonal leaderboards, and earn XP, coins, and badges.',
        ctaPrimary: 'Start Playing',
        ctaSecondary: '1v1 Live Battle',
      },
      modes: {
        mcq: 'Standard MCQ',
        emoji: 'Emoji Puzzle',
        poster: 'Poster Mystery',
        dialogue: 'Dialogue Booth',
        timeline: 'Timeline Reels',
      },
      common: {
        playNow: 'Play Now',
        loading: 'Loading...',
        signIn: 'Sign In',
        signUp: 'Create Account',
        signOut: 'Sign Out',
        coins: 'Coins',
        xp: 'XP',
        level: 'Level',
        streak: 'Streak',
        language: 'Language',
        installApp: 'Install App',
        offlineBanner: 'Offline Mode — Cached assets active.',
      },
    },
  },
  es: {
    translation: {
      nav: {
        home: 'Arena',
        play: 'Modos',
        daily: 'Diario',
        leaderboard: 'Clasificación',
        multiplayer: 'Duelo 1v1',
        social: 'Amigos',
        tournaments: 'Torneos',
        submit: 'Enviar Quiz',
        profile: 'Perfil',
        admin: 'Admin',
      },
      hero: {
        title: 'Demuestra cuánto sabes de cine.',
        subtitle:
          'Juega cinco modos de trivia cinematográfica, compite en vivo 1v1 y gana XP, monedas e insignias.',
        ctaPrimary: 'Empezar',
        ctaSecondary: 'Batalla 1v1',
      },
      modes: {
        mcq: 'Opción Múltiple',
        emoji: 'Adivina con Emojis',
        poster: 'Póster Misterioso',
        dialogue: 'Diálogos',
        timeline: 'Línea de Tiempo',
      },
      common: {
        playNow: 'Jugar',
        loading: 'Cargando...',
        signIn: 'Iniciar sesión',
        signUp: 'Crear cuenta',
        signOut: 'Salir',
        coins: 'Monedas',
        xp: 'XP',
        level: 'Nivel',
        streak: 'Racha',
        language: 'Idioma',
        installApp: 'Instalar App',
        offlineBanner: 'Modo sin conexión — Datos en caché.',
      },
    },
  },
  hi: {
    translation: {
      nav: {
        home: 'एरिना',
        play: 'क्विज़ मोड',
        daily: 'डेली और स्पिन',
        leaderboard: 'रैंकिंग',
        multiplayer: '1v1 मुकाबला',
        social: 'दोस्त',
        tournaments: 'टूर्नामेंट',
        submit: 'क्विज़ भेजें',
        profile: 'प्रोफ़ाइल',
        admin: 'एडमिन',
      },
      hero: {
        title: 'सिनेमा की अपनी समझ साबित करें।',
        subtitle:
          'पाँच फ़िल्म ट्रिविया मोड खेलें, दोस्तों से लाइव 1v1 मुकाबला करें और XP, कॉइन्स व बैज जीतें।',
        ctaPrimary: 'खेलना शुरू करें',
        ctaSecondary: '1v1 लाइव बैटल',
      },
      modes: {
        mcq: 'स्टैंडर्ड MCQ',
        emoji: 'इमोजी पहेली',
        poster: 'पोस्टर मिस्ट्री',
        dialogue: 'डायलॉग बूथ',
        timeline: 'टाइमलाइन रील्स',
      },
      common: {
        playNow: 'खेलें',
        loading: 'लोड हो रहा है...',
        signIn: 'साइन इन',
        signUp: 'अकाउंट बनाएं',
        signOut: 'साइन आउट',
        coins: 'कॉइन्स',
        xp: 'XP',
        level: 'लेवल',
        streak: 'स्ट्रीक',
        language: 'भाषा',
        installApp: 'ऐप इंस्टॉल करें',
        offlineBanner: 'ऑफ़लाइन मोड — कैश्ड डेटा सक्रिय।',
      },
    },
  },
  fr: {
    translation: {
      nav: {
        home: 'Arène',
        play: 'Modes',
        daily: 'Quotidien',
        leaderboard: 'Classement',
        multiplayer: 'Duel 1v1',
        social: 'Amis',
        tournaments: 'Tournois',
        submit: 'Proposer',
        profile: 'Profil',
        admin: 'Admin',
      },
      hero: {
        title: 'Prouvez votre culture cinéma.',
        subtitle:
          'Jouez à cinq modes trivia, affrontez vos amis en 1v1 en direct et gagnez XP, pièces et badges.',
        ctaPrimary: 'Jouer',
        ctaSecondary: 'Duel 1v1',
      },
      modes: {
        mcq: 'QCM Standard',
        emoji: 'Puzzle Emoji',
        poster: 'Affiche Mystère',
        dialogue: 'Répliques',
        timeline: 'Chronologie',
      },
      common: {
        playNow: 'Jouer',
        loading: 'Chargement...',
        signIn: 'Connexion',
        signUp: 'Créer un compte',
        signOut: 'Déconnexion',
        coins: 'Pièces',
        xp: 'XP',
        level: 'Niveau',
        streak: 'Série',
        language: 'Langue',
        installApp: 'Installer',
        offlineBanner: 'Mode hors ligne — Cache actif.',
      },
    },
  },
};

const savedLang = typeof window !== 'undefined' ? window.localStorage.getItem('cinequiz_lang') || 'en' : 'en';

i18n.use(initReactI18next).init({
  resources,
  lng: ['en', 'es', 'hi', 'fr'].includes(savedLang) ? savedLang : 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
