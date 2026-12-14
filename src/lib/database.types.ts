export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activity: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          release_id: string | null
          song_id: string | null
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          release_id?: string | null
          song_id?: string | null
          type: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          release_id?: string | null
          song_id?: string | null
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      artist_notes: {
        Row: {
          body: string
          created_at: string
          id: string
          read_at: string | null
          song_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          read_at?: string | null
          song_id: string
          user_id?: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          read_at?: string | null
          song_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "artist_notes_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_notes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      badges: {
        Row: {
          created_at: string
          description: string
          icon: string
          id: string
          is_custom: boolean
          key: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          icon?: string
          id?: string
          is_custom?: boolean
          key?: string | null
          name: string
        }
        Update: {
          created_at?: string
          description?: string
          icon?: string
          id?: string
          is_custom?: boolean
          key?: string | null
          name?: string
        }
        Relationships: []
      }
      credits: {
        Row: {
          id: string
          name: string
          position: number
          release_id: string | null
          role: string
          song_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          position?: number
          release_id?: string | null
          role: string
          song_id?: string | null
        }
        Update: {
          id?: string
          name?: string
          position?: number
          release_id?: string | null
          role?: string
          song_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credits_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credits_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      extras: {
        Row: {
          body: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["extra_kind"]
          media_path: string | null
          position: number
          release_id: string | null
          rule_release_id: string | null
          rule_song_id: string | null
          rule_threshold: number | null
          rule_type: Database["public"]["Enums"]["extra_rule"]
          rule_unlock_at: string | null
          show_when_locked: boolean
          song_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["extra_kind"]
          media_path?: string | null
          position?: number
          release_id?: string | null
          rule_release_id?: string | null
          rule_song_id?: string | null
          rule_threshold?: number | null
          rule_type?: Database["public"]["Enums"]["extra_rule"]
          rule_unlock_at?: string | null
          show_when_locked?: boolean
          song_id?: string | null
          title?: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["extra_kind"]
          media_path?: string | null
          position?: number
          release_id?: string | null
          rule_release_id?: string | null
          rule_song_id?: string | null
          rule_threshold?: number | null
          rule_type?: Database["public"]["Enums"]["extra_rule"]
          rule_unlock_at?: string | null
          show_when_locked?: boolean
          song_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "extras_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "extras_rule_release_id_fkey"
            columns: ["rule_release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "extras_rule_song_id_fkey"
            columns: ["rule_song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "extras_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          code: string
          expires_at: string
          id: string
          kind: Database["public"]["Enums"]["invite_kind"]
          label: string
          redeemed_at: string | null
          redeemed_by: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          code?: string
          expires_at: string
          id?: string
          kind?: Database["public"]["Enums"]["invite_kind"]
          label?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          user_id?: string | null
        }
        Update: {
          code?: string
          expires_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["invite_kind"]
          label?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_redeemed_by_fkey"
            columns: ["redeemed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      listen_sessions: {
        Row: {
          buckets: number[]
          end_reason: Database["public"]["Enums"]["listen_end"] | null
          exit_ms: number
          heard_ms: number
          id: string
          is_full: boolean
          is_play: boolean
          last_report_at: string
          release_id: string | null
          song_id: string
          started_at: string
          user_id: string
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          buckets: number[]
          end_reason?: Database["public"]["Enums"]["listen_end"] | null
          exit_ms?: number
          heard_ms?: number
          id: string
          is_full?: boolean
          is_play?: boolean
          last_report_at?: string
          release_id?: string | null
          song_id: string
          started_at?: string
          user_id: string
          version_id?: string | null
        }
        Update: {
          buckets?: number[]
          end_reason?: Database["public"]["Enums"]["listen_end"] | null
          exit_ms?: number
          heard_ms?: number
          id?: string
          is_full?: boolean
          is_play?: boolean
          last_report_at?: string
          release_id?: string | null
          song_id?: string
          started_at?: string
          user_id?: string
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "listen_sessions_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listen_sessions_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listen_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listen_sessions_version_fkey"
            columns: ["song_id", "version_id"]
            isOneToOne: false
            referencedRelation: "song_versions"
            referencedColumns: ["song_id", "id"]
          },
        ]
      }
      manual_unlocks: {
        Row: {
          created_at: string
          extra_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          extra_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          extra_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "manual_unlocks_extra_id_fkey"
            columns: ["extra_id"]
            isOneToOne: false
            referencedRelation: "extras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manual_unlocks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_color: string
          avatar_emoji: string
          created_at: string
          display_name: string
          id: string
          onboarded_at: string | null
          role: Database["public"]["Enums"]["user_role"]
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_color?: string
          avatar_emoji?: string
          created_at?: string
          display_name: string
          id: string
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          username: string
        }
        Update: {
          avatar_color?: string
          avatar_emoji?: string
          created_at?: string
          display_name?: string
          id?: string
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          username?: string
        }
        Relationships: []
      }
      rankings: {
        Row: {
          release_id: string
          song_ids: string[]
          submitted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          release_id: string
          song_ids: string[]
          submitted_at?: string
          user_id: string
        }
        Update: {
          release_id?: string
          song_ids?: string[]
          submitted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rankings_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rankings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          song_id: string
          t_ms: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          song_id: string
          t_ms: number
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          song_id?: string
          t_ms?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      release_audience: {
        Row: {
          release_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          release_id: string
          user_id: string
        }
        Update: {
          release_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "release_audience_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_audience_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      release_completions: {
        Row: {
          completed_at: string
          in_order: boolean
          listener_number: number
          release_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          in_order?: boolean
          listener_number: number
          release_id: string
          user_id: string
        }
        Update: {
          completed_at?: string
          in_order?: boolean
          listener_number?: number
          release_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "release_completions_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_completions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      release_tracks: {
        Row: {
          available_at: string | null
          edition: Database["public"]["Enums"]["track_edition"]
          is_hidden: boolean
          position: number
          release_id: string
          song_id: string
        }
        ComputedFields: never
        Insert: {
          available_at?: string | null
          edition?: Database["public"]["Enums"]["track_edition"]
          is_hidden?: boolean
          position: number
          release_id: string
          song_id: string
        }
        Update: {
          available_at?: string | null
          edition?: Database["public"]["Enums"]["track_edition"]
          is_hidden?: boolean
          position?: number
          release_id?: string
          song_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "release_tracks_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "release_tracks_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      releases: {
        Row: {
          allow_lyric_cards: boolean
          audience_mode: Database["public"]["Enums"]["audience_mode"]
          cover_blur_path: string | null
          cover_path: string | null
          created_at: string
          id: string
          intro_video_path: string | null
          note_audio_path: string | null
          note_text: string | null
          palette: Json | null
          release_at: string | null
          show_titles_before_drop: boolean
          show_versions: boolean
          shuffle_lock: boolean | null
          shuffle_lock_mode: Database["public"]["Enums"]["shuffle_lock_mode"]
          status: Database["public"]["Enums"]["release_status"]
          teaser_text: string | null
          theme: Json | null
          title: string
          type: Database["public"]["Enums"]["release_type"]
        }
        ComputedFields: never
        Insert: {
          allow_lyric_cards?: boolean
          audience_mode?: Database["public"]["Enums"]["audience_mode"]
          cover_blur_path?: string | null
          cover_path?: string | null
          created_at?: string
          id?: string
          intro_video_path?: string | null
          note_audio_path?: string | null
          note_text?: string | null
          palette?: Json | null
          release_at?: string | null
          show_titles_before_drop?: boolean
          show_versions?: boolean
          shuffle_lock?: boolean | null
          shuffle_lock_mode?: Database["public"]["Enums"]["shuffle_lock_mode"]
          status?: Database["public"]["Enums"]["release_status"]
          teaser_text?: string | null
          theme?: Json | null
          title?: string
          type?: Database["public"]["Enums"]["release_type"]
        }
        Update: {
          allow_lyric_cards?: boolean
          audience_mode?: Database["public"]["Enums"]["audience_mode"]
          cover_blur_path?: string | null
          cover_path?: string | null
          created_at?: string
          id?: string
          intro_video_path?: string | null
          note_audio_path?: string | null
          note_text?: string | null
          palette?: Json | null
          release_at?: string | null
          show_titles_before_drop?: boolean
          show_versions?: boolean
          shuffle_lock?: boolean | null
          shuffle_lock_mode?: Database["public"]["Enums"]["shuffle_lock_mode"]
          status?: Database["public"]["Enums"]["release_status"]
          teaser_text?: string | null
          theme?: Json | null
          title?: string
          type?: Database["public"]["Enums"]["release_type"]
        }
        Relationships: []
      }
      settings: {
        Row: {
          daily_full_listen_cap: number
          day_one_hours: number
          default_shuffle_lock: boolean
          full_listen_percent: number
          id: number
          play_seconds: number
          reaction_emoji: string[]
          reactions_per_song: number
        }
        ComputedFields: never
        Insert: {
          daily_full_listen_cap?: number
          day_one_hours?: number
          default_shuffle_lock?: boolean
          full_listen_percent?: number
          id?: number
          play_seconds?: number
          reaction_emoji?: string[]
          reactions_per_song?: number
        }
        Update: {
          daily_full_listen_cap?: number
          day_one_hours?: number
          default_shuffle_lock?: boolean
          full_listen_percent?: number
          id?: number
          play_seconds?: number
          reaction_emoji?: string[]
          reactions_per_song?: number
        }
        Relationships: []
      }
      song_totals: {
        Row: {
          first_full_at: string | null
          full_listens: number
          plays: number
          song_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          first_full_at?: string | null
          full_listens?: number
          plays?: number
          song_id: string
          user_id: string
        }
        Update: {
          first_full_at?: string | null
          full_listens?: number
          plays?: number
          song_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "song_totals_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "song_totals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      song_versions: {
        Row: {
          analysis_path: string | null
          audio_path: string
          created_at: string
          duration_ms: number
          id: string
          label: string
          lyrics: Json | null
          lyrics_plain: string | null
          song_id: string
        }
        ComputedFields: never
        Insert: {
          analysis_path?: string | null
          audio_path: string
          created_at?: string
          duration_ms: number
          id?: string
          label?: string
          lyrics?: Json | null
          lyrics_plain?: string | null
          song_id: string
        }
        Update: {
          analysis_path?: string | null
          audio_path?: string
          created_at?: string
          duration_ms?: number
          id?: string
          label?: string
          lyrics?: Json | null
          lyrics_plain?: string | null
          song_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "song_versions_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      songs: {
        Row: {
          created_at: string
          current_version_id: string | null
          features: string[]
          id: string
          loop_video_path: string | null
          theme: Json | null
          title: string
          visualizer_style: Database["public"]["Enums"]["visualizer_style"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_version_id?: string | null
          features?: string[]
          id?: string
          loop_video_path?: string | null
          theme?: Json | null
          title?: string
          visualizer_style?: Database["public"]["Enums"]["visualizer_style"]
        }
        Update: {
          created_at?: string
          current_version_id?: string | null
          features?: string[]
          id?: string
          loop_video_path?: string | null
          theme?: Json | null
          title?: string
          visualizer_style?: Database["public"]["Enums"]["visualizer_style"]
        }
        Relationships: [
          {
            foreignKeyName: "songs_current_version_fkey"
            columns: ["id", "current_version_id"]
            isOneToOne: false
            referencedRelation: "song_versions"
            referencedColumns: ["song_id", "id"]
          },
        ]
      }
      tour_views: {
        Row: {
          release_id: string
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          release_id: string
          seen_at?: string
          user_id: string
        }
        Update: {
          release_id?: string
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_views_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_views_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_badges: {
        Row: {
          awarded_at: string
          badge_id: string
          release_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string
          badge_id: string
          release_id?: string | null
          user_id: string
        }
        Update: {
          awarded_at?: string
          badge_id?: string
          release_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_badges_badge_id_fkey"
            columns: ["badge_id"]
            isOneToOne: false
            referencedRelation: "badges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_badges_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_badges_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activity_feed: {
        Args: { p_limit?: number }
        Returns: {
          created_at: string
          data: Json
          id: string
          release_id: string
          type: string
          user_id: string
        }[]
      }
      add_deluxe_track: {
        Args: {
          p_available_at?: string
          p_duration_ms: number
          p_release_id: string
          p_song_id: string
          p_title: string
          p_version_id: string
        }
        Returns: number
      }
      add_track: {
        Args: {
          p_duration_ms: number
          p_release_id: string
          p_song_id: string
          p_title: string
          p_version_id: string
        }
        Returns: number
      }
      add_version: {
        Args: {
          p_duration_ms: number
          p_label: string
          p_song_id: string
          p_version_id: string
        }
        Returns: undefined
      }
      delete_release: { Args: { p_release_id: string }; Returns: boolean }
      finish_onboarding: {
        Args: {
          p_avatar_color: string
          p_avatar_emoji: string
          p_display_name: string
        }
        Returns: {
          avatar_color: string
          avatar_emoji: string
          created_at: string
          display_name: string
          id: string
          onboarded_at: string | null
          role: Database["public"]["Enums"]["user_role"]
          username: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hide_track: {
        Args: { p_release_id: string; p_song_id: string }
        Returns: string
      }
      keep_alive: { Args: Record<PropertyKey, never>; Returns: string }
      listen_dropoff: {
        Args: { p_release_id: string; p_song_id: string }
        Returns: {
          exits: number[]
          finished: number
          heard: number[]
          listens: number
        }[]
      }
      listen_stats: {
        Args: { p_release_id?: string }
        Returns: {
          first_at: string
          full_listens: number
          heard_ms: number
          heard_through: number
          last_at: string
          plays: number
          release_id: string
          skips: number
          song_id: string
          starts: number
          user_id: string
        }[]
      }
      media_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          bytes: number
          created_at: string
          name: string
        }[]
      }
      net_check: { Args: Record<PropertyKey, never>; Returns: string }
      publish_release: { Args: { p_release_id: string }; Returns: string }
      ranking_state: { Args: { p_release_id: string }; Returns: Json }
      react: {
        Args: { p_emoji: string; p_song_id: string; p_t_ms: number }
        Returns: {
          created_at: string
          emoji: string
          id: string
          song_id: string
          t_ms: number
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "reactions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      release_extras: {
        Args: { p_as_friend?: boolean; p_release_id: string }
        Returns: {
          body: string
          have: number
          id: string
          kind: Database["public"]["Enums"]["extra_kind"]
          media_path: string
          need: number
          position: number
          release_id: string
          rule_release_id: string
          rule_song_id: string
          rule_type: Database["public"]["Enums"]["extra_rule"]
          song_id: string
          title: string
          unlock_at: string
          unlocked: boolean
        }[]
      }
      release_progress: {
        Args: { p_release_id: string }
        Returns: {
          completed_at: string
          heard: number
          listener_number: number
          lock_on: boolean
          shuffle_locked: boolean
          strict: boolean
          tracks: number
        }[]
      }
      remove_track: {
        Args: { p_release_id: string; p_song_id: string }
        Returns: boolean
      }
      remove_version: {
        Args: { p_song_id: string; p_version_id: string }
        Returns: boolean
      }
      reorder_tracks: {
        Args: { p_release_id: string; p_song_ids: string[] }
        Returns: undefined
      }
      report_listen: {
        Args: {
          p_buckets: number[]
          p_end_reason?: Database["public"]["Enums"]["listen_end"]
          p_exit_ms: number
          p_heard_ms: number
          p_release_id: string
          p_session_id: string
          p_song_id: string
          p_version_id: string
        }
        Returns: {
          counts_as_full: boolean
          counts_as_play: boolean
        }[]
      }
      schedule_release: {
        Args: { p_release_at: string; p_release_id: string }
        Returns: string
      }
      see_tour: { Args: { p_release_id: string }; Returns: string }
      set_audience: {
        Args: {
          p_mode: Database["public"]["Enums"]["audience_mode"]
          p_release_id: string
          p_user_ids: string[]
        }
        Returns: number
      }
      show_track: {
        Args: { p_release_id: string; p_song_id: string }
        Returns: undefined
      }
      storage_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      stub_shelf: {
        Args: { p_user_id: string }
        Returns: {
          completed_at: string
          listener_number: number
          listeners: number
          release_id: string
        }[]
      }
      submit_ranking: {
        Args: { p_release_id: string; p_song_ids: string[] }
        Returns: undefined
      }
      unpublish_release: { Args: { p_release_id: string }; Returns: boolean }
      upcoming_releases: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          palette: Json
          release_at: string
          server_now: string
          teaser_text: string
          theme: Json
          track_count: number
        }[]
      }
    }
    Enums: {
      audience_mode: "everyone" | "selected"
      extra_kind:
        | "audio"
        | "note"
        | "images"
        | "video"
        | "visualizer"
        | "hidden_track"
      extra_rule:
        | "always"
        | "song_listens"
        | "release_complete"
        | "date"
        | "group_goal"
        | "manual"
      invite_kind: "invite" | "reset"
      listen_end: "finished" | "skipped" | "closed"
      release_status: "draft" | "scheduled" | "live"
      release_type: "single" | "ep" | "album"
      shuffle_lock_mode: "all_tracks" | "in_order"
      track_edition: "standard" | "deluxe"
      user_role: "admin" | "listener"
      visualizer_style: "auto" | "glow" | "bars" | "particles"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      audience_mode: ["everyone", "selected"],
      extra_kind: [
        "audio",
        "note",
        "images",
        "video",
        "visualizer",
        "hidden_track",
      ],
      extra_rule: [
        "always",
        "song_listens",
        "release_complete",
        "date",
        "group_goal",
        "manual",
      ],
      invite_kind: ["invite", "reset"],
      listen_end: ["finished", "skipped", "closed"],
      release_status: ["draft", "scheduled", "live"],
      release_type: ["single", "ep", "album"],
      shuffle_lock_mode: ["all_tracks", "in_order"],
      track_edition: ["standard", "deluxe"],
      user_role: ["admin", "listener"],
      visualizer_style: ["auto", "glow", "bars", "particles"],
    },
  },
} as const
